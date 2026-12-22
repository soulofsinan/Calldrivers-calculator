import test from 'node:test';
import assert from 'node:assert/strict';
import {customerCsv,collectCustomerRows} from '../admin/customer-export.js';
test('exports only selected customer and accounting fields, protects spreadsheet cells',()=>{
 const data=customerCsv({trips:[{id:'trip-1',driverUid:'driver-1',customerPhone:'+919999999999',amountPaise:58000,status:'completed',createdAt:new Date('2026-12-22T00:00Z'),createdBy:'admin-1',notes:'Trip note',pickup:'Trip pickup',dropoff:'Trip dropoff',amountNotes:'Fare note'}],calculations:[{id:'cd-1',uid:'driver-1',number:1,amounts:[58000],status:'paid'}],paymentAudit:[{id:'a',calculationId:'cd-1',number:1,driverUid:'driver-1',amountPaise:6890,adminUid:'admin-1',previousStatus:'pending',status:'paid',changedAt:new Date('2026-12-22T00:00Z'),note:'secret-note'}]});
 assert.match(data,/'\+919999999999/);
 assert.match(data,/580\.00/);assert.match(data,/68\.90/);assert.match(data,/CD00000001/);assert.match(data,/admin-1/);
 assert.match(data,/Trip pickup/);assert.match(data,/Trip dropoff/);assert.match(data,/Fare note/);assert.match(data,/Trip note/);assert.match(data,/secret-note/);assert.equal(data.split('\r\n').length,5);assert.ok(data.trimEnd().split('\r\n').every(row=>row.split(',').length===26));
});

test('reads later pages in stable document-ID order and aborts on permission errors',async()=>{
 const calls=[], all=Array.from({length:352},(_,i)=>({id:String(i).padStart(4,'0'),data:()=>({amountPaise:i})}));
 const sdk={collection:(_,key)=>key,query:(...parts)=>parts,limit:n=>n,orderBy:id=>id,documentId:()=> '__name__',startAfter:d=>d.id,
 getDocsFromServer:async([key,order,...filters])=>{calls.push([key,order,...filters]);const docs=key==='trips'?all.filter(d=>filters.length<2||d.id>filters[0]).slice(0,350):[];return {size:docs.length,docs};}};
 const {result,count}=await collectCustomerRows({},sdk);
 assert.equal(count,352);assert.equal(result.trips[351].id,'0351');assert.deepEqual(calls[1],['trips','__name__','0349',350]);
 await assert.rejects(collectCustomerRows({}, {...sdk,getDocsFromServer:async q=>{if(q[0]==='calculations')throw Error('permission-denied');return sdk.getDocsFromServer(q);}}),/permission-denied/);
 let reads=0;
 await assert.rejects(collectCustomerRows({}, {...sdk,getDocsFromServer:async q=>{reads++;return sdk.getDocsFromServer(q);}},()=>reads<2),/access changed/i);
});
