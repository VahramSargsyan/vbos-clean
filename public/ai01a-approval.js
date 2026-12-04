'use strict';
const $=id=>document.getElementById(id);
const id=new URLSearchParams(location.search).get('intent');
let view=null,busy=false;
function update(){
 const matched=view&&$('pairing').value.trim().toUpperCase()===view.pairing;
 $('confirm').disabled=busy||!matched||view.saved===true;
 $('revoke').disabled=busy||!matched;
 $('reload').disabled=busy;
}
async function post(op,body){
 const r=await fetch('/api/ai01a/'+op,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store'});
 const p=await r.json();if(!r.ok)throw Error('Операция отклонена: HTTP '+r.status);return p;
}
async function inspect(){
 if(busy)return;
 busy=true;view=null;$('pairing').value='';$('card').textContent='';$('receipt').textContent='';update();
 try{
  view=await post('inspect',{intentId:id});
  $('card').textContent=JSON.stringify({action:view.action,environment:view.environment,card:view.card,pairing:view.pairing,expiresAt:view.expiresAt,requestKey:view.intentId,payloadDigest:view.payloadDigest},null,2);
  $('status').textContent=view.saved?'Операция уже сохранена.':'Сравните карточку и код с ChatGPT. Только кнопка подтверждения создаёт запись.';
  if(view.saved)$('receipt').textContent=JSON.stringify({saved:true,clientId:view.clientId,requestKey:view.requestKey,payloadDigest:view.payloadDigest},null,2);
 }catch(e){$('status').textContent=e.message+'. Если сессия устарела, войдите в VBOS TEST.'}
 finally{busy=false;update()}
}
$('pairing').addEventListener('input',update);
$('reload').addEventListener('click',inspect);
async function act(op){
 if(busy||!view||$('pairing').value.trim().toUpperCase()!==view.pairing)return;
 if(op==='confirm'&&view.saved)return;
 if(op==='revoke'&&!confirm('Закрыть синтетический пилот?'))return;
 busy=true;update();
 try{
  const r=await post(op,{intentId:view.intentId,payloadDigest:view.payloadDigest,pairing:$('pairing').value.trim().toUpperCase(),csrf:view.csrf});
  $('receipt').textContent=JSON.stringify(r,null,2);
  $('status').textContent=op==='confirm'?'Клиент сохранён. UUID и receipt ниже.':'Пилот закрыт.';
  if(op==='confirm')view={...view,...r};else view=null;
 }catch(e){$('status').textContent=e.message+'. При неизвестном результате нажмите «Проверить состояние операции». Не создавайте новый запрос.';view=null}
 finally{busy=false;update()}
}
$('confirm').addEventListener('click',()=>act('confirm'));
$('revoke').addEventListener('click',()=>act('revoke'));
if(/^[0-9a-f-]{36}$/.test(id??''))inspect();else $('status').textContent='Неверная ссылка на намерение.';
