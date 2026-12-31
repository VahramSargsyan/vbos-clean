/* Append-only native qualification snapshots. Independent of task scores, payroll and assignments. */
import {createHash} from 'node:crypto';
const rankCodes=['H0','H1','H2','H3','M1','M2','M3'];
const fields=['wLevel','sLevel','hLevel','cLevel','dLevel','qaLevel','lLevel'];
const cols=['w_level','s_level','h_level','c_level','d_level','qa_level','l_level'];
const selection='id,worker_id,revision,rank_code,'+cols.join(',')+',coaching_stage,change_note,created_at';
const value=(v,min,max,E)=>{
 if(v===null||v==='')return null;
 if(typeof v!=='number'&&!(typeof v==='string'&&/^\d$/.test(v)))throw new E(400,'Неверный уровень допуска или стадия.');
 const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)throw new E(400,'Неверный уровень допуска или стадия.');return n;
};
export function normalizeQualification(p,uuid,E){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['workerId','revision','rankCode','coachingStage','changeNote','requestKey',...fields].includes(k)))throw new E(400,'Недопустимое поле квалификации.');
 if((typeof p.revision!=='number'&&!(typeof p.revision==='string'&&/^\d+$/.test(p.revision)))||!Number.isInteger(Number(p.revision))||Number(p.revision)<0||Number(p.revision)>2147483645)throw new E(400,'Некорректная версия квалификации.');
 if(p.rankCode!==null&&p.rankCode!==''&&!rankCodes.includes(p.rankCode))throw new E(400,'Неизвестный разряд.');
 if(typeof p.changeNote!=='string'||!p.changeNote.trim()||p.changeNote.length>2000)throw new E(400,'Укажи основание изменения: наблюдаемый факт, проверку или решение руководителя.');
 const result={workerId:uuid(p.workerId),revision:Number(p.revision),rankCode:p.rankCode||null};
 for(const f of fields)result[f]=value(p[f],0,3,E);
 result.coachingStage=value(p.coachingStage,1,4,E);result.changeNote=p.changeNote.trim();
 return result;
}
export async function workerQualificationRead(pool,workerId,{uuid,AppError:E}){
 const id=uuid(workerId),w=(await pool.query('SELECT id,status FROM public.mvp_workers WHERE id=$1',[id])).rows[0];
 if(!w)throw new E(404,'Исполнитель не найден.');
 const r=(await pool.query('SELECT '+selection+' FROM public.mvp_worker_qualification_history WHERE worker_id=$1 ORDER BY revision DESC LIMIT 21',[id])).rows;
 return {workerId:id,workerStatus:w.status,current:r[0]??null,revision:r[0]?.revision??0,history:r.slice(0,20),hasMore:r.length>20};
}
export async function workerQualificationSave({pool,p,key,uuid,AppError:E}){
 const n=normalizeQualification(p,uuid,E),digest=createHash('sha256').update(JSON.stringify(n)).digest('hex'),c=await pool.connect();
 try{
  await c.query('BEGIN');
  // Serialize all writes for this existing staff identity, including first snapshot.
  const w=(await c.query('SELECT id,status FROM public.mvp_workers WHERE id=$1 FOR UPDATE',[n.workerId])).rows[0];
  if(!w)throw new E(404,'Исполнитель не найден.');
  const previous=(await c.query('SELECT '+selection+',payload_sha256 FROM public.mvp_worker_qualification_history WHERE request_key=$1',[key])).rows[0];
  if(previous){if(previous.worker_id!==n.workerId||previous.payload_sha256!==digest)throw new E(409,'Ключ запроса уже использован для другой квалификации.');delete previous.payload_sha256;await c.query('COMMIT');return {saved:true,item:previous,deduplicated:true};}
  if(w.status!=='active')throw new E(409,'Квалификация изменяется только у действующего сотрудника.');
  const current=(await c.query('SELECT '+selection+' FROM public.mvp_worker_qualification_history WHERE worker_id=$1 ORDER BY revision DESC LIMIT 1',[n.workerId])).rows[0]??null;
  if((current?.revision??0)!==n.revision)throw new E(409,'Квалификация изменилась. Обнови карточку.');
  // Record only actual changes; note alone cannot manufacture an extra qualification event.
  if([n.rankCode,...fields.map(f=>n[f]),n.coachingStage].every((v,i)=>v===[current?.rank_code??null,...cols.map(f=>current?.[f]??null),current?.coaching_stage??null][i]))throw new E(409,'Нет изменений квалификации.');
  const item=(await c.query('INSERT INTO public.mvp_worker_qualification_history(worker_id,revision,rank_code,'+cols.join(',')+',coaching_stage,change_note,request_key,payload_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING '+selection,[n.workerId,n.revision+1,n.rankCode,...fields.map(f=>n[f]),n.coachingStage,n.changeNote,key,digest])).rows[0];
  await c.query('COMMIT');return {saved:true,item};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});if(e?.code==='23505')throw new E(409,'Квалификация или ключ запроса уже изменились.');throw e;}finally{c.release();}
}

// Bounded roster projection of the latest saved qualification; no history or notes in /api/state.
export async function workerQualificationRoster(pool,workers){
 if(!workers.length)return workers;
 let latest;
 try{latest=(await pool.query('SELECT DISTINCT ON (worker_id) worker_id,revision,rank_code,coaching_stage FROM public.mvp_worker_qualification_history WHERE worker_id=ANY($1::uuid[]) ORDER BY worker_id,revision DESC',[workers.map(w=>w.id)])).rows;}
 catch(e){if(e?.code==='42P01')return workers;throw e;} // Older isolated schemas may not have deployed qualification yet.
 const byId=new Map(latest.map(q=>[q.worker_id,q]));
 return workers.map(w=>{const q=byId.get(w.id);return {...w,qualification_revision:q?.revision??0,qualification_rank_code:q?.rank_code??null,qualification_coaching_stage:q?.coaching_stage??null};});
}
