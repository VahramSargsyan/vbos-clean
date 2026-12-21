// Customer-facing, allowlisted CSV. No storage, network, quote keys or work rates.
const cellText=value=>{
 const text=String(value??'').replace(/\b(?:MAT|SRV)-\d{4}-\d{4,12}\b/gi,'[код скрыт]')
  .replace(/\bUSR:[0-9a-f-]{36}\b/gi,'[код скрыт]');
 // Quoting alone does not prevent spreadsheet formula execution.
 const risky=/^[\p{White_Space}\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(text)||/^[\t\r\n]/.test(text);
 return '"'+(risky?"'":'')+text.replace(/"/g,'""')+'"';
};
const cellNumber=value=>{
 if(value===null||value===undefined||value==='')return '';
 const raw=String(value);
 if(!/^\d+(?:\.\d{1,3})?$/.test(raw))throw Error('Некорректное число в клиентской смете.');
 const [whole,frac='']=raw.split('.'),decimal=frac.replace(/0+$/,'');
 return whole+(decimal?','+decimal:'');
};
export const CLIENT_RESULT_SECTIONS=Object.freeze([['works','Работы'],['sewer','Материалы канализации'],['plumbing','Материалы сантехники'],['heating','Материалы отопления']].map(Object.freeze));
export const defaultClientExportSections=hasHeating=>['sewer','plumbing',...(hasHeating?['heating']:[])];
const scaledAmount=value=>{
 const raw=String(value);
 if(!/^\d+(?:\.\d{1,3})?$/.test(raw))throw Error('Некорректное число в клиентской смете.');
 const [whole,frac='']=raw.split('.');
 return BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0'));
};
const amountText=n=>String(n/1000n)+'.'+String(n%1000n).padStart(3,'0');
export function serializeClientEstimateCsv({works,materials,knownLaborAMD,workIncomplete},selected=defaultClientExportSections(materials.some(r=>r.section==='heating'))){
 if(!Array.isArray(selected)||selected.some(s=>!CLIENT_RESULT_SECTIONS.some(([key])=>key===s)))throw Error('Не определён раздел выгрузки.');
 if(materials.some(r=>!CLIENT_RESULT_SECTIONS.slice(1).some(([key])=>key===r.section)))throw Error('Не определён раздел материала.');
 const selectedWorks=selected.includes('works')?works:[],selectedMaterials=materials.filter(r=>selected.includes(r.section));
 if(!selectedWorks.length&&!selectedMaterials.length)throw Error('Нет выбранных позиций для выгрузки.');
 const result=[['Раздел','Наименование','Количество','Ед.','Цена материала AMD/ед.','Сумма материала AMD'].map(cellText)];
 const nameWithWarning=r=>r.warning?String(r.name)+' · '+String(r.warning):r.name;
 for(const r of selectedWorks){
  // Never read a work rate, amount, reference, profile, key or snapshot.
  result.push([cellText('Работы'),cellText(r.name),cellNumber(r.quantity),cellText(r.unit),'','']);
 }
 for(const [key,label] of CLIENT_RESULT_SECTIONS.slice(1))for(const r of selectedMaterials.filter(x=>x.section===key)){
  result.push([cellText(label),cellText(nameWithWarning(r)),cellNumber(r.quantity),cellText(r.unit),cellNumber(r.unitPriceAMD),cellNumber(r.totalAMD)]);
 }
 // Scope totals use canonical row amounts, never rates or recipe quantities.
 const materialsAmount=selectedMaterials.reduce((sum,r)=>sum+(r.totalAMD==null||r.totalAMD===''?0n:scaledAmount(r.totalAMD)),0n);
 const laborAmount=selectedWorks.length?scaledAmount(knownLaborAMD):0n;
 const summary=(name,value)=>[cellText('Итого'),cellText(name),'','','',cellNumber(amountText(value))];
 if(selectedMaterials.length)result.push(summary('Материалы — известная сумма выбранных разделов',materialsAmount));
 if(selectedWorks.length)result.push(summary('Работы — общая известная сумма',laborAmount));
 if(selectedWorks.length&&selectedMaterials.length)result.push(summary('Известный итог выбранных разделов',materialsAmount+laborAmount));
 const warnings=[
  selectedMaterials.some(r=>r.incomplete||r.unitPriceAMD==null||r.totalAMD==null)?'Не все выбранные материалы имеют цену; неоценённые суммы не включены в итог.':'',
  selectedWorks.length&&workIncomplete?'Не все выбранные работы имеют цену; неподтверждённые цены «от» не включены в итог.':'',
  selectedMaterials.some(r=>r.unresolved)?'Назначение или состав отдельных выбранных материалов требуют уточнения.':''
 ].filter(Boolean);
 if(warnings.length)result.push([cellText('Примечание'),cellText(warnings.join(' ')),'','','','']);
 // UTF-8 BOM, semicolon field separator, decimal comma, CRLF records.
 return '\uFEFF'+result.map(row=>row.join(';')).join('\r\n')+'\r\n';
}
