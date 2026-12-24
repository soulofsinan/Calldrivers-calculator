import { total, reference } from '../model.js?v=3.3.15';

const HEADER=['Record type','Record ID','Driver UID','Trip ID','Calculation ID','CD reference','Customer phone','Amount INR','Status','Previous status','Created at UTC','Updated at UTC','Created by UID','Accepted at UTC','Accepted by UID','Started at UTC','Started by UID','Ended or changed at UTC','Ended or changed by UID','Paid at UTC','Pickup','Dropoff','Fare notes','Trip notes','Calculation entries INR','Payment audit note'];
const time=t=>{const d=t?.toDate?.()??t;return d instanceof Date&&Number.isFinite(+d)?d.toISOString():'';};
const rupees=n=>Number.isSafeInteger(n)?(n/100).toFixed(2):'';
function csvCell(value){
 let text=String(value??'').replace(/[\x00-\x1f\x7f]/g,' ');
 if(/^\s*[=+\-@]/.test(text))text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
export function customerCsv({trips,calculations,paymentAudit}){
 const rows=[HEADER];
 for(const t of trips) rows.push(['Trip',t.id,t.driverUid,t.id,'','',t.customerPhone,rupees(t.amountPaise),t.status,'',time(t.createdAt),time(t.updatedAt),t.createdBy,time(t.acceptedAt),t.acceptedBy,time(t.startedAt),t.startedBy,time(t.endedAt),t.endedBy,'',t.pickup,t.dropoff,t.amountNotes,t.notes,'','']);
 for(const c of calculations) rows.push(['Calculation',c.id,c.uid,'',c.id,reference(c.number),'',rupees(Array.isArray(c.amounts)?total(c.amounts):null),c.status,'',time(c.createdAt),'','','','','','','','',time(c.paidAt),'','','','',Array.isArray(c.amounts)?c.amounts.map(rupees).join(' + '):'','']);
 for(const a of paymentAudit) rows.push(['Payment audit',a.id,a.driverUid,'',a.calculationId,reference(a.number),'',rupees(a.amountPaise),a.status,a.previousStatus,'','','','','','','',time(a.changedAt),a.adminUid,'','','','','','',a.note]);
 return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
export async function collectCustomerRows(db,{collection,query,limit,getDocsFromServer,orderBy,documentId,startAfter},stillCurrent=()=>true){
 const keys=['trips','calculations','paymentAudit'], pageSize=350, max=25000;
 const result={};
 let count=0;
 for(const key of keys){
  const base=collection(db,key), rows=[];let cursor;
  do {
   if(!stillCurrent())throw Error('Admin access changed. No file downloaded.');
   const snap=await getDocsFromServer(query(base,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(pageSize)));
   if(!stillCurrent())throw Error('Admin access changed. No file downloaded.');
   count+=snap.size;
   if(count>max)throw Error('Too many records for one customer export. Use the protected backup tool.');
   rows.push(...snap.docs.map(d=>({...d.data(),id:d.id})));
   cursor=snap.size===pageSize?snap.docs.at(-1):null;
  } while(cursor);
  result[key]=rows;
 }
 return {result,count};
}
export async function downloadCustomerCsv(db,sdk,stillCurrent=()=>true,adminUid){
 if(!adminUid||!stillCurrent())throw Error('Administrator access required.');
 const {result,count}=await collectCustomerRows(db,sdk,stillCurrent);
 const role=await sdk.getDocFromServer(sdk.doc(db,'admins',adminUid));
 if(!role.exists()||!stillCurrent())throw Error('Admin access changed. No file downloaded.');
 const url=URL.createObjectURL(new Blob([customerCsv(result)],{type:'text/csv;charset=utf-8'})), a=document.createElement('a');
 a.href=url;a.download='CD-customer-data-'+new Date().toISOString().slice(0,10)+'.csv';
 try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
 return count;
}
