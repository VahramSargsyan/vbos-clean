// Explicit only fictional apartment/variants; never infer mappings from commercial descriptions.
import {pilotInput} from './checklist-c1-pilot.mjs';
import {PILOT_TEMPLATE} from '../../checklist-c1-model.mjs';
export const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export function fixture(n=0,flags={}){
 const x=pilotInput(flags);
 if(n){
  x.estimate.id=id(n*100+1);x.estimate.sourceLeadId=id(n*100+2);x.estimate.workOrderId=id(n*100+3);
  x.order.id=x.estimate.workOrderId;x.version.estimateId=x.estimate.id;x.version.snapshot.sourceLeadId=x.estimate.sourceLeadId;
 }
 for(const [i,l] of x.version.snapshot.lines.entries()){
  l.position=i+1;
  if(l.syntheticVariant){
   l.calculation={sourceAction:'C1B_SYNTHETIC_HVAC_STAGE_ONLY',syntheticVariant:l.syntheticVariant};
   l.unitPriceAMD='1';l.priceSource='OWNER_ENTERED';
  }
 }
 return x;
}
export const pilots=[fixture(),fixture(1,{heating:true,ufh:true}),fixture(2),fixture(4)];
export const pilotIds=pilots.map(x=>x.order.id);
export const identity=x=>({orderId:x.order.id,estimateId:x.estimate.id,acceptedRevision:x.estimate.acceptedRevision});
export const spec=x=>({points:x.points.map(p=>({id:p.id,room:p.room,fixture:p.fixture,
 parameter:{value:p.parameter.value,unit:p.parameter.unit,basis:p.parameter.basis}})),
 mapping:structuredClone(x.mapping),template:structuredClone(PILOT_TEMPLATE)});
export const testLogin='c1c-test-owner';
