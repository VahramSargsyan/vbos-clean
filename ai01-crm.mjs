// Local candidate, base 6fd458fe077913a95db51ebea74588529bccd931.
// No network, database credentials or implicit production authority.
import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
export class Ai01Error extends Error { constructor(status,code){super(code);this.status=status;} }
const fail=(status,code)=>{throw new Ai01Error(status,code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const eq=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
function exact(o,keys){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))fail(400,'INVALID_FIELDS');}
function str(x,max,required=false){if(x===undefined&&!required)return '';if(typeof x!=='string'||x.trim().length>max||(required&&!x.trim())||/[\u0000-\u001f\u007f]/.test(x))fail(400,'INVALID_FIELD');return x.trim();}
export function normalizeCard(x){exact(x,['name','phone','email','address','notes']);return {name:str(x.name,160,true),phone:str(x.phone,60),email:str(x.email,200),address:str(x.address,500),notes:str(x.notes,5000),status:'active',clientTier:'',referralStatus:'',clientLabelNote:''};}
export const cardDigest=card=>sha(JSON.stringify(card));
const project='vbos_ai01_crm_test';
const route='AI01_CRM_TEST';
const fields=r=>({id:r.id,name:r.name,phone:r.phone,status:r.status});
const editable=({name,phone,email,address,notes})=>({name,phone,email,address,notes});
// withGrant must hold a shared revocation lock on the durable grant through the
// operation; commit must validate/bind request key and payload inside the same
// PostgreSQL transaction as guardedClientAction. See INTEGRATION.md.
export function createAi01Crm({config,store,clock=Date.now,newKey=randomUUID}){
 config=Object.freeze({...config});
 const enabled=config?.environment===route&&config?.database===project&&typeof config.owner==='string'&&config.owner.length>0&&hex(config.signingKey)&&typeof config.grantId==='string'&&uuid(config.grantId);
 const ready=()=>{if(!enabled)fail(503,'AI01_DISABLED')};
 function sign(p){const body=Buffer.from(JSON.stringify(p)).toString('base64url');return body+'.'+createHmac('sha256',Buffer.from(config.signingKey,'hex')).update(body).digest('hex');}
 function verify(t,kind){
  if(typeof t!=='string'||t.length>2200)fail(403,'APPROVAL_INVALID');
  const p=t.split('.');if(p.length!==2||!p[0]||!eq(createHmac('sha256',Buffer.from(config.signingKey,'hex')).update(p[0]).digest('hex'),p[1]))fail(403,'APPROVAL_INVALID');
  let v;try{v=JSON.parse(Buffer.from(p[0],'base64url').toString('utf8'))}catch{fail(403,'APPROVAL_INVALID')}
  if(!v||v.kind!==kind||v.lane!==route||v.database!==project||v.owner!==config.owner||v.grant!==config.grantId||!uuid(v.key)||!hex(v.digest)||!Number.isSafeInteger(v.exp)||clock()>=v.exp)fail(403,'APPROVAL_INVALID');return v;
 }
 function grantArgs(header){ready();if(typeof header!=='string'||!/^Bearer [a-f0-9]{64}$/.test(header))fail(401,'GRANT_REQUIRED');return {id:config.grantId,tokenHash:sha(header.slice(7)),owner:config.owner,lane:route,database:project};}
 const withMachine=(header,fn)=>store.withGrant(grantArgs(header),fn);
 function ownerCheck(ctx){ready(); // only trusted server middleware may supply ctx, never JSON input
  if(ctx?.sessionValid!==true||ctx?.sameOrigin!==true||ctx?.owner!==config.owner)fail(403,'OWNER_REQUIRED');}
 const match=(card,t)=>{if(!eq(cardDigest(card),t.digest))fail(409,'CARD_CHANGED')};
 const binding=(t,card)=>({requestKey:t.key,payloadDigest:t.digest,grantId:t.grant,owner:t.owner,lane:t.lane,database:t.database,card});
 return Object.freeze({
  async search(header,input){exact(input,['q']);const q=str(input.q,80,true);if(q.length<2)fail(400,'INVALID_QUERY');return withMachine(header,async tx=>({items:(await tx.searchClients(q,20)).slice(0,20).map(fields)}));},
  async draft(header,input){const card=normalizeCard(input);return withMachine(header,async tx=>{const key=newKey();if(!uuid(key))fail(500,'KEY_INVALID');const d={kind:'draft',lane:route,database:project,owner:config.owner,grant:config.grantId,key,digest:cardDigest(card),exp:clock()+600000};return {card:editable(card),fixedFields:{status:card.status,clientTier:card.clientTier,referralStatus:card.referralStatus,clientLabelNote:card.clientLabelNote},requestKey:key,payloadDigest:d.digest,draftToken:sign(d),duplicates:(await tx.findPhoneDuplicates(card.phone)).slice(0,20).map(fields),saved:false};});},
  async approve(ctx,input){ownerCheck(ctx);exact(input,['card','draftToken']);const card=normalizeCard(input.card),d=verify(input.draftToken,'draft');match(card,d);return store.withOwnerGrant({id:config.grantId,owner:config.owner,lane:route,database:project},async()=>({requestKey:d.key,payloadDigest:d.digest,approvalToken:sign({...d,kind:'approved',exp:Math.min(d.exp,clock()+120000)})}));},
  async create(header,input){exact(input,['card','approvalToken']);return withMachine(header,async tx=>{const card=normalizeCard(input.card),d=verify(input.approvalToken,'approved');match(card,d);const result=await tx.commitCanonicalClient(binding(d,card));if(!result||!uuid(result.id)||result.requestKey!==d.key||!eq(result.payloadDigest,d.digest))fail(502,'COMMIT_UNCONFIRMED');return {saved:true,id:result.id,requestKey:d.key,payloadDigest:d.digest,replayed:result.replayed===true};});},
  async readback(header,input){exact(input,['requestKey','payloadDigest']);if(!uuid(input.requestKey)||!hex(input.payloadDigest))fail(400,'INVALID_READBACK');return withMachine(header,async tx=>{const x=await tx.readReceipt(input.requestKey,config.grantId);if(!x)return {found:false};if(!eq(x.payloadDigest,input.payloadDigest)||!uuid(x.id))fail(409,'RECEIPT_MISMATCH');return {found:true,id:x.id,requestKey:input.requestKey,payloadDigest:x.payloadDigest};});},
  async revoke(ctx){ownerCheck(ctx);return store.revokeGrant({id:config.grantId,owner:config.owner,lane:route,database:project});}
 });
}
