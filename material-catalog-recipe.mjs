// MAT-01: no second recipe writer. Owner-confirmed proposals use the existing
// Estimator action within the catalog transaction, including its revision ledger.
import {randomUUID} from 'node:crypto';
import {estimatorCardsRead,estimatorCardAction} from './estimator-cards.mjs';
class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=message=>{throw new ApiError(409,message);};
export async function applyMaterialRecipeProposal(client,proposal){
 const p=proposal.payload;
 if(!p.workEvidenceRef)fail('WORK_EVIDENCE_REQUIRED');
 await client.query('SELECT pg_advisory_xact_lock(20261114,3501)');
 const cards=await estimatorCardsRead({pool:client,AppError:ApiError});
 const card=cards.items.find(x=>x.cardKey===proposal.card_key);
 if(!card||card.status!=='active'||card.revision!==proposal.base_revision)fail('STALE_RECIPE_REVISION');
 if(card.recipeMode==='SOURCE'&&(!card.materials.length||card.materials.some(m=>!m.materialId||!m.sourceLineId)))fail('SOURCE_RECIPE_LINKS_REQUIRED');
 const m=(await client.query("SELECT material_id,name,base_unit FROM public.mvp_material_identities WHERE material_id=$1 AND status='active' AND is_canonical",[proposal.material_id])).rows[0];
 if(!m)fail('ACTIVE_CANONICAL_MATERIAL_REQUIRED');
 const materials=card.materials.map(({canonicalMaterialId,...row})=>({...row}));
 if(proposal.proposal_type==='RECIPE_COMPONENT'){
  if(!p.section||!p.proposedQuantity)fail('COMPONENT_SECTION_AND_QUANTITY_REQUIRED');
  if(card.materials.some(x=>(x.canonicalMaterialId??x.materialId)===m.material_id))fail('POTENTIAL_DUPLICATE_COMPONENT_REVIEW_REQUIRED');
  materials.push({name:m.name,unit:m.base_unit,section:p.section,quantity:p.proposedQuantity,materialId:m.material_id,sourceLineId:'OWNER:'+randomUUID()});
 }else{
  const matches=materials.filter(x=>x.sourceLineId===p.sourceLineId);
  if(matches.length!==1)fail('RECIPE_LINE_REVIEW_REQUIRED');
  const row=matches[0];
  if(row.unit!==m.base_unit)fail('RECIPE_UNIT_CONFLICT');
  if(proposal.proposal_type==='RECIPE_NORM'){
   const original=card.materials.find(x=>x.sourceLineId===p.sourceLineId);
   if((original.canonicalMaterialId??row.materialId)!==m.material_id||!p.proposedQuantity)fail('RECIPE_MATERIAL_OR_QUANTITY_CONFLICT');
   row.quantity=p.proposedQuantity;
  }else if(proposal.proposal_type==='RECIPE_LINK'){
   if(row.materialId&&row.materialId!==m.material_id)fail('EXISTING_RECIPE_LINK_REVIEW_REQUIRED');
   row.materialId=m.material_id;
  }else fail('UNKNOWN_RECIPE_PROPOSAL');
 }
 const result=await estimatorCardAction({pool:null,transactionClient:client,type:'estimator_card_save',p:{...card,recipeMode:'OWNER_OVERRIDE',materials},key:randomUUID(),AppError:ApiError});
 return {...result,materialId:m.material_id,previousRevision:card.revision,previousMaterials:card.materials,materials};
}
