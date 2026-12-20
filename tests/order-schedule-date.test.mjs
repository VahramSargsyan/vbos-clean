import assert from 'node:assert/strict';
import {test} from 'node:test';
import pg from 'pg';
import {syncWorkOrderScheduleTx} from '../order-schedule.mjs';

test('automatic order schedule preserves PostgreSQL civil dates across host time zones', async()=>{
 const originalTZ=process.env.TZ;
 try{
  for(const tz of ['Asia/Yerevan','UTC','America/Los_Angeles']){
   process.env.TZ=tz;
   const parseDate=pg.types.getTypeParser(1082);
   const day='2026-12-20';
   const order={id:'order',object_id:'object',title:'Synthetic',status:'open',planned_on:parseDate(day)};
   let old=null, writes=0;
   const client={query:async(sql,args)=>{
    if(sql.startsWith('SELECT'))return {rows:old?[old]:[]};
    ++writes;
    const [status,start,end,date]=sql.startsWith('INSERT')?args:args.slice(1);
    old={id:'auto',status,start_at:start,end_at:end,schedule_date:parseDate(date),object_id:order.object_id,title:order.title};
    assert.equal(start,date+'T05:00:00.000Z',tz);
    assert.equal(end,date+'T06:00:00.000Z',tz);
    return {rows:[{id:old.id}]};
   }};
   assert.equal((await syncWorkOrderScheduleTx(client,order)).action,'created');
   assert.equal(old.start_at,day+'T05:00:00.000Z',tz);
   assert.equal((await syncWorkOrderScheduleTx(client,order)).action,'unchanged');
   assert.equal(writes,1);
   const moved='2027-01-12';
   order.planned_on=parseDate(moved);
   assert.equal((await syncWorkOrderScheduleTx(client,order)).action,'updated');
   assert.equal(old.start_at,moved+'T05:00:00.000Z',tz);
   order.planned_on=null;
   assert.equal((await syncWorkOrderScheduleTx(client,order)).action,'updated');
   assert.equal(old.status,'cancelled');
   assert.equal(old.start_at,moved+'T05:00:00.000Z',tz);
   assert.equal((await syncWorkOrderScheduleTx(client,order)).action,'unchanged');
   assert.equal(writes,3);
  }
 }finally{if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;}
});
