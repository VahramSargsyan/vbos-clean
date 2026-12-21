const $=id=>document.getElementById(id);
const status=$('status'),paste=$('paste'),previewButton=$('preview'),review=$('review'),fields=$('fields'),authorize=$('authorize'),cancel=$('cancel'),revoke=$('revoke');
let csrf=null,draft=null,busy=false,attempted=false,suspended=false;
const names=[['name','Имя'],['phone','Телефон'],['email','Email'],['address','Адрес'],['notes','Примечание']];
const fixed=[['status','Статус'],['clientTier','Категория'],['referralStatus','Рекомендация'],['clientLabelNote','Метка']];
function sync(){
 const ready=!!csrf&&!busy&&!suspended;
 paste.disabled=!ready||!!draft;
 previewButton.disabled=!ready||!!draft||!paste.value.trim();
 authorize.disabled=!ready||!draft;
 cancel.disabled=!ready||attempted||(!draft&&!paste.value);
 revoke.disabled=!ready;
 review.hidden=!draft;
 authorize.textContent=attempted?'Повторить то же подтверждение':'Подтвердить '+(draft?.cards.length??'')+' '+(draft?.cards.length===1?'карточку':'карточки');
}
function clearLocal(){draft=null;attempted=false;paste.value='';fields.replaceChildren();sync();}
function parsedCards(){
 const x=JSON.parse(paste.value.trim()),cards=Array.isArray(x)?x:[x];
 if(cards.length<1||cards.length>2||cards.some(c=>!c||typeof c!=='object'||Array.isArray(c)))throw Error('FORMAT');
 return cards;
}
function show(d){
 if(!Array.isArray(d.cards)||d.cards.length<1||d.cards.length>2||typeof d.previewId!=='string'||!d.fixedFields)throw Error('PREVIEW_RESPONSE');
 fields.replaceChildren();
 d.cards.forEach((card,i)=>{
  const group=document.createElement('article'),heading=document.createElement('h3'),list=document.createElement('dl');
  heading.textContent='Карточка '+(i+1);group.append(heading,list);
  for(const [key,label] of [...names,...fixed]){
   const value=Object.hasOwn(card,key)?card[key]:d.fixedFields[key];
   if(typeof value!=='string')throw Error('PREVIEW_RESPONSE');
   const term=document.createElement('dt'),detail=document.createElement('dd');
   term.textContent=label;detail.textContent=value||'—';detail.dataset.field=key;list.append(term,detail);
  }
  fields.append(group);
 });
 draft=d;paste.value='';attempted=false;
}
async function post(body){
 const r=await fetch('/api/ice/owner-batch',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ICE-CSRF':csrf},body:JSON.stringify(body)});
 if(!r.ok)throw Error('NOT_CONFIRMED');
 return r.json();
}
async function ready(){
 try{
  const r=await fetch('/api/ice/owner-batch',{credentials:'same-origin',cache:'no-store'});
  if(!r.ok)throw Error();
  csrf=(await r.json()).csrf;
  if(typeof csrf!=='string'||!(/^[0-9a-f]{64}$/).test(csrf))throw Error();
  status.textContent='Вставь карточку, затем проверь её.';
 }catch{csrf=null;status.textContent='Сначала войди в VBOS TEST как владелец.';}
 sync();
}
paste.addEventListener('input',sync);
previewButton.addEventListener('click',async()=>{
 if(!csrf||busy||draft||suspended)return;
 let cards;
 try{cards=parsedCards()}catch{status.textContent='Вставь корректный JSON: один объект или массив из 1–2 карточек.';return;}
 busy=true;sync();
 try{
  const p=await post({confirm:'PREVIEW_CLIENT_CARDS',cards});
  if(suspended)return;
  show(p);status.textContent='Данные проверены. Клиент ещё не создан.';
 }catch{if(!suspended){fields.replaceChildren();status.textContent='Не удалось проверить карточку. Проверь поля и свежесть входа.';}}
 finally{busy=false;sync();}
});
authorize.addEventListener('click',async()=>{
 if(!csrf||busy||!draft||suspended)return;
 const current=draft;busy=true;attempted=true;sync();
 try{
  const b=await post({confirm:'AUTHORIZE_CLIENT_CARDS',cards:current.cards,previewId:current.previewId});
  if(suspended)return;
  if(b.authorized!==true||b.authorizedCount!==current.cards.length)throw Error('NOT_CONFIRMED');
  clearLocal();status.textContent='Разрешение выдано для '+b.authorizedCount+' карточек до '+new Date(b.expiresAt).toLocaleTimeString()+'. Создание клиента ещё не подтверждено.';
 }catch{if(!suspended)status.textContent='Результат не подтверждён. Не меняй данные: можно повторить только то же подтверждение или отозвать разрешение.';}
 finally{busy=false;sync();}
});
cancel.addEventListener('click',async()=>{
 if(!csrf||busy||attempted||suspended)return;
 if(!draft){clearLocal();status.textContent='Очищено. Разрешение не выдано.';return;}
 const id=draft.previewId;busy=true;sync();
 try{
  const b=await post({confirm:'CANCEL_PREVIEW',previewId:id});
  if(suspended)return;
  if(b.cancelled!==true)throw Error();
  clearLocal();status.textContent='Предпросмотр отменён. Разрешение не выдано.';
 }catch{if(!suspended)status.textContent='Отмена не подтверждена. Повтори отмену или отзови разрешение.';}
 finally{busy=false;sync();}
});
revoke.addEventListener('click',async()=>{
 if(!csrf||busy||suspended)return;
 busy=true;sync();
 try{const b=await post({confirm:'REVOKE'});if(suspended)return;if(b.revoked!==true)throw Error();clearLocal();status.textContent='Разрешение отозвано.';}
 catch{if(!suspended)status.textContent='Отзыв не подтверждён. Проверь состояние TEST.';}
 finally{busy=false;sync();}
});
window.addEventListener('pagehide',()=>{suspended=true;csrf=null;clearLocal();});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
void ready();
