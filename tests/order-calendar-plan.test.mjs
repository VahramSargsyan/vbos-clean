import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeCalendarCommand,summarizeCalendar} from '../order-calendar-plan.mjs';
const id='11111111-1111-4111-8111-111111111111';
const b={orderId:id,revision:0,operation:'add_dates',dates:['2027-01-12','2027-01-02'],startClock:'09:00',endClock:'17:00'};
test('normalize exact dates; never guess invalid dates, time or extra financial fields',()=>{
 assert.deepEqual(normalizeCalendarCommand(b).dates,['2027-01-02','2027-01-12']);
 for(const bad of [{...b,dates:['2027-02-30']},{...b,dates:['2027-01-02','2027-01-02']},{...b,endClock:'08:00'},{...b,price:2},{...b,operation:'__proto__'}])assert.throws(()=>normalizeCalendarCommand(bad));
});
test('distinct work days, skipped/actual/future and no fictitious completed workload',()=>{
 const row=(date,status='planned')=>({start_at:date+'T09:00:00+04:00',end_at:date+'T17:00:00+04:00',status});
 const f={actualDates:['2027-01-02','2027-01-04'],items:[row('2027-01-01'),row('2027-01-02'),row('2027-01-08'),row('2027-01-08'),row('2027-01-11','cancelled')]};
 assert.deepEqual(summarizeCalendar({plannedDays:15},f,'2027-01-05'),{scheduledDays:3,actualDays:2,futureDays:1,missedDays:1,remainingToSchedule:12,overPlanDays:0});
});
