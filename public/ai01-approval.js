'use strict';
const $=id=>document.getElementById(id);
let approvedDraft=null;
const reset=()=>{approvedDraft=null;$('approve').disabled=true;$('card').textContent='';$('warning').textContent=''};
$('draft').addEventListener('input',reset);
$('preview').addEventListener('click',()=>{
 reset();$('result').textContent='';
 try{
  const x=JSON.parse($('draft').value);
  if(!x||!x.card||typeof x.card!=='object'||Array.isArray(x.card)||typeof x.draftToken!=='string')throw Error();
  const keys=['name','phone','email','address','notes'];
  if(Object.keys(x.card).some(k=>!keys.includes(k)))throw Error();
  const card=Object.fromEntries(keys.map(k=>{const v=x.card[k]??'';if(typeof v!=='string')throw Error();return [k,v.trim()]}));
  if(!card.name)throw Error();
  approvedDraft={card,draftToken:x.draftToken};
  $('card').textContent=JSON.stringify({...card,status:'active',clientTier:'',referralStatus:'',clientLabelNote:''},null,2);
  $('warning').textContent=card.phone?'Сервер повторно проверит дубликаты при сохранении.':'Телефон не указан; отсутствие телефонных дубликатов не доказано.';
  $('approve').disabled=false;
 }catch{$('result').textContent='Некорректный черновик.'}
});
async function post(op,body){
 const r=await fetch('/api/ai01/'+op,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store'});
 const data=await r.json();if(!r.ok)throw Error('Операция отклонена: HTTP '+r.status);return data;
}
$('approve').addEventListener('click',async()=>{
 if(!approvedDraft)return;
 const p=approvedDraft;reset();
 try{const r=await post('approve',p);$('result').textContent='Подтверждено. Вернитесь в ChatGPT и попросите сохранить эту карточку. ID операции: '+r.requestKey;}
 catch(e){$('result').textContent=e.message;}
});
$('revoke').addEventListener('click',async()=>{
 if(!confirm('Отозвать доступ AI-01 TEST?'))return;
 reset();
 try{await post('revoke',{});$('result').textContent='Доступ отозван.';}catch(e){$('result').textContent=e.message;}
});
