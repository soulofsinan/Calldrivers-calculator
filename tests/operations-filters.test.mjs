import {test} from 'node:test';
import assert from 'node:assert/strict';
import {driverBucket,driverBucketOrder,matchesDriver,tripDateBounds,filterTripRows} from '../admin/operations-filters.js';

test('assignments outrank ready only for approved drivers',()=>{
 assert.equal(driverBucket({status:'blocked'},false,true,'started'),'blocked');
 assert.equal(driverBucket({status:'pending'},false,true,'started'),'pending');
 assert.equal(driverBucket({},true,true,'started'),'on-trip');
 assert.equal(driverBucket({},true,false,'accepted'),'on-trip');
 assert.equal(driverBucket({},true,true,'offered'),'offered');
 assert.equal(driverBucket({},true,false,null),'offline');
 assert.equal(driverBucket({},true,true,null),'ready');
 assert.ok(driverBucketOrder('pending')<driverBucketOrder('ready'));
});
test('driver search handles case, @username, telephone formatting and name fragments',()=>{
 const driver={username:'nishad',phone:'+91 98470-12345'};
 assert.ok(matchesDriver(driver,'Nishad K','NISHAD k'));
 assert.ok(matchesDriver(driver,'Nishad K','@NISHAD'));
 assert.ok(matchesDriver(driver,'Nishad K','(+91)98470'));
 assert.ok(!matchesDriver(driver,'Nishad K','zz98470'));
 assert.ok(!matchesDriver(driver,'Nishad K','@'));
});
test('trip ranges are inclusive of dates in IST; search matches digits of customer number',()=>{
 const row=(id,date,customerPhone)=>({id,trip:{updatedAt:{toMillis:()=>Date.parse(date)},customerPhone}});
 const rows=[row('prior','2026-12-31T18:29:59Z','9847000001'),row('first','2026-12-31T18:30:00Z','+91 98470-00001'),row('other','2027-01-01T05:30:00Z','902220002'),row('next','2027-01-01T18:30:00Z','9847000001')];
 assert.deepEqual(filterTripRows(rows,{phone:'98470 000',from:'2027-01-01',through:'2027-01-01'}).map(x=>x.id),['first']);
 assert.deepEqual(filterTripRows(rows,{from:'2027-01-01'}).map(x=>x.id),['first','other','next']);
 assert.equal(tripDateBounds('2027-02-30',''),null);
 assert.equal(tripDateBounds('2027-01-02','2027-01-01'),null);
 assert.equal(filterTripRows(rows,{phone:'no number'}).length,0);
});
