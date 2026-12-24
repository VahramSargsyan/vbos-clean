const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const E=id(9501),O=id(9502),L=id(9503),B=id(9504);
export function executionFixture(){
 const rows=[
  {quoteKey:'P:0',kind:'WORK',description:'Раковина · Монтаж воды',unit:'точка',quantity:'4.000',cardKey:'WASH',sourceAction:'WATER'},
  {quoteKey:'P:1',kind:'WORK',description:'Раковина · Монтаж канализации',unit:'точка',quantity:'2.000',cardKey:'WASH',sourceAction:'SEWER'},
  {quoteKey:'P:2',kind:'WORK',description:'Раковина · Установка',unit:'шт',quantity:'2.000',cardKey:'WASH',sourceAction:'FIXTURE_INSTALL'},
  {quoteKey:'M:ID:MAT-2099-9990',kind:'MATERIAL',description:'Труба',unit:'м',quantity:'8.000',materialId:'MAT-2099-9990',cardKey:'SPECIAL:COMBINED_MATERIAL',sourceAction:'COMBINED_MATERIAL'}
 ];
 const entries=rows.map((r,i)=>({quoteKey:r.quoteKey,kind:r.kind,name:r.description,unit:r.unit,quantity:r.quantity,materialId:r.materialId??null,source:r.cardKey,sourceAction:r.sourceAction,system:['Вода','Канализация','Установка приборов','Вода'][i]}));
 const lines=rows.map((r,i)=>({lineKey:id(9510+i),position:i+1,kind:r.kind,description:r.description,unit:r.unit,quantity:r.quantity,unitPriceAMD:'1000',priceSource:'OWNER_ENTERED',calculation:{batchId:B,quoteKey:r.quoteKey,cardKey:r.cardKey,sourceAction:r.sourceAction,original:{description:r.description,unit:r.unit,quantity:r.quantity,unitPriceAMD:'1000',priceMode:'OWNER_ENTERED'}},serviceId:null,actionCode:null,serviceSnapshot:null}));
 return {estimate:{id:E,sourceLeadId:L,status:'accepted',revision:2,acceptedRevision:2,workOrderId:O},lines,calculationBatches:[{id:B,mode:'COMBINED_V1',inputSnapshot:{rows,roomGrouping:{version:1,rooms:[{id:'bath',name:'Ванная',input:{cards:{WASH:{quantity:'2'}}}}],details:[{id:'bath',name:'Ванная',entries}]}}}]};
}
