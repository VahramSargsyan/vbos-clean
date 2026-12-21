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
export function serializeClientEstimateCsv({works,materials,knownMaterialsAMD,knownLaborAMD,knownTotalAMD,incomplete,unresolved}){
 const result=[['Раздел','Наименование','Количество','Ед.','Цена материала AMD/ед.','Сумма материала AMD'].map(cellText)];
 const nameWithWarning=r=>r.warning?String(r.name)+' · '+String(r.warning):r.name;
 for(const r of works){
  // Never read a work rate, amount, reference, profile, key or snapshot.
  result.push([cellText('Работы'),cellText(r.name),cellNumber(r.quantity),cellText(r.unit),'','']);
 }
 for(const [key,label] of CLIENT_RESULT_SECTIONS.slice(1))for(const r of materials.filter(x=>x.section===key)){
  result.push([cellText(label),cellText(nameWithWarning(r)),cellNumber(r.quantity),cellText(r.unit),cellNumber(r.unitPriceAMD),cellNumber(r.totalAMD)]);
 }
 if(materials.some(r=>!CLIENT_RESULT_SECTIONS.slice(1).some(([key])=>key===r.section)))throw Error('Не определён раздел материала.');
 const summary=(name,value)=>[cellText('Итого'),cellText(name),'','','',cellNumber(value)];
 result.push(summary('Материалы — известная сумма',knownMaterialsAMD),summary('Работы — общая известная сумма',knownLaborAMD),summary('Общий известный итог',knownTotalAMD));
 if(incomplete||unresolved)result.push([cellText('Примечание'),cellText((incomplete?'Смета неполная: позиции без цены и неподтверждённые цены «от» не включены в итог.':'')+(unresolved?' Назначение или состав отдельных материалов требуют уточнения.':'')).trim(),'','','','']);
 // UTF-8 BOM, semicolon field separator, decimal comma, CRLF records.
 return '\uFEFF'+result.map(row=>row.join(';')).join('\r\n')+'\r\n';
}
