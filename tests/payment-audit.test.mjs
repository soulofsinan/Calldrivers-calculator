import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentEvent,reconcilePayment,recordPayment} from '../admin/payment-audit.js';
const row={id:'cd-3',uid:'driver',number:3,amounts:[58000],status:'pending'};
test('records exact paise and requires a reason for reversals',()=>{
 const event=paymentEvent(row.id,row,'admin',100);
 assert.equal(event.amountPaise,6890);assert.equal(event.adminUid,'admin');assert.equal(event.status,'paid');
 assert.throws(()=>paymentEvent(row.id,{...row,status:'paid'},'admin',100,'  '),/reason/);
 assert.equal(paymentEvent(row.id,{...row,status:'paid'},'admin',100,'Duplicate entry').status,'pending');
 assert.equal(reconcilePayment(row,[]).ok,null);
 assert.equal(reconcilePayment({...row,status:'paid',lastPaymentEvent:'e'},[{...event,id:'e'}]).ok,true);
 assert.equal(reconcilePayment({...row,lastPaymentEvent:'e'},[{...event,id:'e'}]).ok,false);
});
test('writes transition and immutable event together after fresh read',async()=>{
 const calls=[];
 const sdk={doc:(...p)=>p.length===1?{id:'event-1'}:p.at(-1),collection:()=>({}),serverTimestamp:()=> 'time',deleteField:()=> 'removed',
 runTransaction:async(_,fn)=>fn({get:async()=>({exists:()=>true,data:()=>row}),set:(...x)=>calls.push(['set',...x]),update:(...x)=>calls.push(['update',...x])})};
 await recordPayment({},sdk,row,'admin','');
 assert.deepEqual(calls.map(c=>c[0]),['set','update']);assert.equal(calls[1][2].lastPaymentEvent,calls[0][1].id);
 await assert.rejects(recordPayment({},sdk,{...row,status:'paid'},'admin','Correction'),/already changed/);
});
