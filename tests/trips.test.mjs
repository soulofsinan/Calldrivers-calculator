import test from 'node:test';
import assert from 'node:assert/strict';
import {tripDetails,sortedTrips} from '../trip.js';
test('trip contact normalized; fare optional, precise paise; notes separated',()=>{
 const raw={customerPhone:'+91 98765-43210',pickup:' A ',dropoff:' B ',amount:'124.05',amountNotes:'Cash',notes:'Luggage'};
 assert.deepEqual(tripDetails(raw),{pickup:'A',dropoff:'B',customerPhone:'+919876543210',amountPaise:12405,amountNotes:'Cash',notes:'Luggage'});
 assert.equal(tripDetails({...raw,amount:''}).amountPaise,null);
 for(const fields of [{customerPhone:''},{customerPhone:'abc'},{pickup:'  '},{amount:'1.001'},{amount:'-2'},{amount:'1e4'}])assert.throws(()=>tripDetails({...raw,...fields}));
});
test('active-first ordering and status filter',()=>{
 const rows=[['old','started',1],['new','offered',3],['done','completed',4]].map(([id,status,t])=>({id,trip:{status,updatedAt:{toMillis:()=>t}}}));
 assert.deepEqual(sortedTrips(rows).map(x=>x.id),['new','old','done']);
 assert.deepEqual(sortedTrips(rows,'active','oldest').map(x=>x.id),['old','new']);
 assert.deepEqual(sortedTrips(rows,'completed').map(x=>x.id),['done']);
});
