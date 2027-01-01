// Narrow shared voice input contract. No prices, balances, imports, or updates.
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const clean=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n&&!/\p{Cc}/u.test(x);
const id=/^MAT-[0-9]{4}-[0-9]{4,12}$/;
const maker=/^MFR-[a-zA-Z0-9-]{1,100}$/;
const hash=/^[a-f0-9]{64}$/;
const str=x=>x.trim().normalize('NFC');
export function normalizeCatalogCandidate(x,E){
 const bad=()=>{throw new E(400,'CATALOG_INVALID_CANDIDATE')};
 if(!plain(x)||!clean(x.name,500)||!clean(x.evidenceRef,500))bad();
 const common={action:x.action,name:str(x.name),evidenceRef:str(x.evidenceRef)};
 if(x.action==='material_create'){
  if(Object.keys(x).some(k=>!['action','name','evidenceRef','baseUnit','brandFree','systemCode','categoryCode','productType','manufacturingMaterial'].includes(k))||x.brandFree!==true||!clean(x.baseUnit,30))bad();
  const classes={};for(const k of ['systemCode','categoryCode','productType','manufacturingMaterial']){if(x[k]!=null&&!clean(x[k],120))bad();classes[k]=x[k]==null?null:str(x[k]);}
  return {...common,baseUnit:str(x.baseUnit),brandFree:true,...classes};
 }
 if(x.action==='manufacturer_create'){
  if(Object.keys(x).some(k=>!['action','name','evidenceRef'].includes(k)))bad();return common;
 }
 if(x.action==='variant_create'){
  if(Object.keys(x).some(k=>!['action','name','evidenceRef','materialId','revision','baseUnit','manufacturerId','manufacturerCode','barcode'].includes(k))||!id.test(x.materialId??'')||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483646||!clean(x.baseUnit,30)||!Object.hasOwn(x,'manufacturerId')||!(x.manufacturerId===null||typeof x.manufacturerId==='string'&&maker.test(x.manufacturerId)))bad();
  for(const k of ['manufacturerCode','barcode'])if(x[k]!=null&&!clean(x[k],120))bad();
  return {...common,materialId:x.materialId,revision:x.revision,baseUnit:str(x.baseUnit),manufacturerId:x.manufacturerId,manufacturerCode:x.manufacturerCode==null?null:str(x.manufacturerCode),barcode:x.barcode==null?null:str(x.barcode)};
 }
 bad();
}
export function normalizeCatalogRead(x,E){
 const bad=()=>{throw new E(400,'CATALOG_INVALID_READ')};
 if(!plain(x))bad();
 if(x.operation==='preview'){
  if(Object.keys(x).length!==2)bad();return {operation:'preview',candidate:normalizeCatalogCandidate(x.candidate,E)};
 }
 if(x.operation==='search'){
  if(Object.keys(x).some(k=>!['operation','kind','query','materialId'].includes(k))||!['materials','manufacturers','variants'].includes(x.kind)||!clean(x.query,160)||str(x.query).length<2||x.materialId!==undefined&&(x.kind!=='variants'||!id.test(x.materialId)))bad();
  return {operation:'search',kind:x.kind,query:str(x.query),...(x.materialId?{materialId:x.materialId}:{})};
 }
 bad();
}
export function normalizeCatalogCommand(x,E){
 if(!plain(x)||Object.keys(x).length!==3||x.confirmed!==true||!hash.test(x.previewDigest??''))throw new E(400,'CATALOG_EXPLICIT_CONFIRMATION_REQUIRED');
 return {candidate:normalizeCatalogCandidate(x.candidate,E),previewDigest:x.previewDigest,confirmed:true};
}
