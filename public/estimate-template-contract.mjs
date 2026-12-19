import {normalizeMagistrals} from './estimate-magistrals.mjs';
import {listPlumbingItems} from './estimate-plumbing.mjs';
const systemKeys=new Set(listPlumbingItems().map(x=>x.cardKey));
// Reusable wizard inputs only; no quote prices or estimate snapshots.
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const assert=(x,m='Неверная комплектация шаблона.')=>{if(!x)throw Error(m);};
const decimal=(x,max,min=0)=>{const s=String(x??'0').replace(',','.');assert(/^\d{1,5}(?:\.\d{1,3})?$/.test(s)&&Number(s)>=min&&Number(s)<=max);return String(Number(s));};
const integer=(x,max,min=0)=>{assert(typeof x==='number'||(typeof x==='string'&&/^\d+$/.test(x)));const n=Number(x);assert(Number.isInteger(n)&&n>=min&&n<=max);return n;};
const bool=x=>x===true;
const cardKey=/^(?:USR:[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})$/;
const heatCodes=['BAXI','SEC','SECL','PS'];
const routeKeys=[20,25,32].flatMap(d=>['external','hidden'].map(m=>d+'_'+m));
export function normalizeTemplate(raw){
 assert(object(raw)&&object(raw.cards)&&object(raw.config));
 const cards={},config={};
 const keys=Object.keys(raw.cards).sort();assert(keys.length<=500);
 for(const key of keys){
  assert(systemKeys.has(key)||cardKey.test(key));cards[key]={quantity:String(integer(raw.cards[key]?.quantity,50,1))};
  const c=raw.config[key];assert(object(c));
  config[key]={water:bool(c.water),sewer:bool(c.sewer),install:bool(c.install)};
  assert(config[key].water||config[key].sewer||config[key].install,'Выбери действия для '+key);
 }
 const h=raw.heatSelection??{},hc=raw.heatConfig??{};
 const counts=Object.fromEntries(heatCodes.map(k=>[k,integer(h.counts?.[k]??0,50)]));
 assert(Object.values(counts).reduce((a,b)=>a+b,0)<=100);
 const heatSelection={counts,floorMeters:decimal(h.floorMeters,10000),risers:integer(h.risers??0,100),collectors:integer(h.collectors??0,100),routes:false};
 const devices={},routes={},collectors=[];
 for(const k of heatCodes)for(let i=0;i<counts[k];i++){
  const key=k+'_'+i,c=hc.devices?.[key];assert(object(c));
  assert(['ppr','metal'].includes(c.valves));
  assert(['external','hidden'].includes(c.mount));
  devices[key]={valves:c.valves,mount:c.mount};
  if(k==='PS'){assert(['last','middle'].includes(c.position));devices[key].position=c.position;}
 }
 for(const k of routeKeys){
  const r=hc.routes?.[k]??{};
  routes[k]={meters:decimal(r.meters,10000),corners90:String(integer(r.corners90??0,10000)),corners45:String(integer(r.corners45??0,10000)),beams:String(integer(r.beams??0,10000))};
 }
 heatSelection.routes=Object.values(routes).some(r=>Object.values(r).some(v=>Number(v)>0));
 for(let i=0;i<heatSelection.collectors;i++)collectors.push(String(integer(hc.collectors?.[i],100,1)));
 const chasing=bool(raw.chasing),extraMaterials=bool(raw.extraMaterials),magistrals=normalizeMagistrals(raw.magistrals,{template:true});
 assert(magistrals.length||keys.length||chasing||extraMaterials||heatSelection.routes||Number(heatSelection.floorMeters)||heatSelection.risers||heatSelection.collectors||Object.values(counts).some(Boolean),'Шаблон пуст.');
 assert(['ECONOM','STANDARD_PLUS','VIP'].includes(raw.tariff));
 const extraMaterialsNote=typeof raw.extraMaterialsNote==='string'?raw.extraMaterialsNote.slice(0,180):'';
 return {version:1,cards,config,...(magistrals.length?{magistrals}:{}),tariff:raw.tariff,includeMaterials:bool(raw.includeMaterials),useFixedPrices:bool(raw.useFixedPrices),chasing,chasingMeters:chasing?decimal(raw.chasingMeters,10000,0.001):'1',extraMaterials,extraMaterialsNote,heatSelection,heatConfig:{devices,routes,collectors}};
}
export function unavailableTemplateCards(configuration,activeKeys){
 const available=new Set(activeKeys);
 return Object.keys(configuration.cards).filter(k=>!available.has(k));
}
export function instantiateTemplate(configuration){
 const c=normalizeTemplate(configuration);
 return {...c,step:2,domain:Object.keys(c.cards).length||c.magistrals?.length?'plumbing':'heating',magistrals:normalizeMagistrals(c.magistrals),chasingPrice:'',extraMaterialsAmount:'0',preview:null,quotePrices:{},pricedResult:null,heatPreview:null,heatMaterialSnapshot:null,combinedQuotePrices:{}};
}
