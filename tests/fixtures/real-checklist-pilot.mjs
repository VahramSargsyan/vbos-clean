// Synthetic inputs only. No real order, private price, ID or SOP text committed.
import {previewInput} from '../../public/checklist-estimate-preview.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const syntheticRealPilot=()=>{
 const x=previewInput(),b=x.calculationBatches[0],g=b.inputSnapshot.roomGrouping;
 x.estimate={id:id(1),sourceLeadId:id(2),status:'accepted',revision:2,acceptedRevision:2,workOrderId:id(3)};
 const row={quoteKey:'test-mains',kind:'WORK',description:'TEST common sewer main',quantity:'8.000',unit:'м',cardKey:'SPECIAL:MAGISTRAL',sourceAction:'MAGISTRAL_INSTALL'};
 b.inputSnapshot.rows.push(row);
 g.details.push({id:'unassigned',name:'Не распределено',entries:[{quoteKey:row.quoteKey,kind:'WORK',name:row.description,quantity:row.quantity,unit:row.unit,source:row.cardKey,sourceAction:row.sourceAction,system:'Канализация',materialId:null}]});
 x.lines.push({lineKey:id(4),position:x.lines.length+1,kind:'WORK',description:row.description,quantity:row.quantity,unit:row.unit,unitPriceAMD:'1',priceSource:'OWNER_ENTERED',calculation:{batchId:b.id,quoteKey:row.quoteKey,cardKey:row.cardKey,sourceAction:row.sourceAction,original:{description:row.description,quantity:row.quantity,unit:row.unit,unitPriceAMD:'1',priceMode:'OWNER_ENTERED'}},serviceId:null});
 return x;
};
