import assert from 'node:assert/strict';
// Independent RFC-style semicolon parser for downloaded text, including embedded
// line breaks and doubled quotes. Every record must have exactly six fields.
export function readClientCsv(csv){
 assert.ok(csv.startsWith('\uFEFF'),'UTF-8 BOM required');
 const records=[];let row=[],field='',quoted=false,i=1;
 while(i<csv.length){
  const c=csv[i++];
  if(quoted){
   if(c==='"'&&csv[i]==='"'){field+='"';i++;}
   else if(c==='"')quoted=false;
   else field+=c;
  }else if(c==='"'&&field==='')quoted=true;
  else if(c===';'){row.push(field);field='';}
  else if(c==='\r'&&csv[i]==='\n'){i++;row.push(field);assert.equal(row.length,6);records.push(row);row=[];field='';}
  else field+=c;
 }
 assert.equal(quoted,false);assert.deepEqual(row,[]);assert.equal(field,'');
 assert.deepEqual(records.shift(),['Раздел','Наименование','Количество','Ед.','Цена материала AMD/ед.','Сумма материала AMD']);
 return records;
}
export const csvNumber=value=>value===''?null:Number(value.replace(',','.'));
