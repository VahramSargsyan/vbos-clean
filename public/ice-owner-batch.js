const status=document.getElementById('status'),authorize=document.getElementById('authorize'),revoke=document.getElementById('revoke');
let csrf;
async function ready(){
 try{const r=await fetch('/api/ice/owner-batch',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const b=await r.json();csrf=b.csrf;authorize.disabled=revoke.disabled=false;status.textContent='Авторизованный TEST. Выбери действие.';}
 catch{status.textContent='Сначала войди в VBOS TEST как владелец.';}
}
async function apply(confirm){
 authorize.disabled=revoke.disabled=true;
 try{const r=await fetch('/api/ice/owner-batch',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-ICE-CSRF':csrf},body:JSON.stringify({confirm})});if(!r.ok)throw Error();const b=await r.json();status.textContent=b.revoked?'Разрешение отозвано.':'Две тестовые команды разрешены до '+new Date(b.expiresAt).toLocaleTimeString()+'.';}
 catch{status.textContent='Операция не подтверждена. Проверь состояние TEST и свежесть входа.';}
 finally{authorize.disabled=revoke.disabled=false;}
}
authorize.addEventListener('click',()=>apply('AUTHORIZE_2_SYNTHETIC_CLIENTS'));revoke.addEventListener('click',()=>apply('REVOKE'));void ready();
