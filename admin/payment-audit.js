import {total,stamp,money,reference} from '../model.js?v=3.3.12';

export function paymentEvent(calculationId,row,adminUid,changedAt,note=''){
  const reason=String(note).trim(), previousStatus=row.status;
  if(!['pending','paid'].includes(previousStatus))throw Error('Unknown payment status.');
  if(reason.length>250 || (previousStatus==='paid' && reason.length<3))throw Error('Enter a reversal reason of 3–250 characters.');
  return {calculationId,driverUid:row.uid,number:row.number??null,previousStatus,
    status:previousStatus==='paid'?'pending':'paid',amountPaise:total(row.amounts),adminUid,changedAt,note:reason};
}

export async function recordPayment(db,sdk,row,adminUid,note,stillCurrent=()=>true){
  const {collection,doc,runTransaction,serverTimestamp,deleteField}=sdk;
  const calculation=doc(db,'calculations',row.id), eventRef=doc(collection(db,'paymentAudit'));
  await runTransaction(db,async tx=>{
    const live=await tx.get(calculation);
    if(!stillCurrent())throw Error('Selection changed. Reopen the transaction.');
    if(!live.exists()||live.data().status!==row.status)throw Error('Payment status already changed. Review the latest history.');
    const event=paymentEvent(row.id,live.data(),adminUid,serverTimestamp(),note);
    tx.set(eventRef,event);
    tx.update(calculation,{status:event.status,paidAt:event.status==='paid'?serverTimestamp():deleteField(),lastPaymentEvent:eventRef.id});
  });
}

export function reconcilePayment(row,events) {
  if(!row.lastPaymentEvent)return {ok:null,text:'Legacy record: no audited payment change yet.'};
  const latest=events.find(e=>e.id===row.lastPaymentEvent);
  const ok=!!latest&&latest.calculationId===row.id&&latest.driverUid===row.uid&&
    latest.number===(row.number??null)&&latest.amountPaise===total(row.amounts)&&latest.status===row.status;
  return {ok,text:ok?'Audit matches recorded status and amount.':'Audit does not match this snapshot. Refresh and verify before recording another change.'};
}

export function showPaymentAudit(container,{db,sdk,row,admins=new Map(),stillCurrent=()=>true}){
  const d=container.ownerDocument, build=(tag,text)=>{const el=d.createElement(tag);el.textContent=text;return el;};
  const heading=build('h2','Payment audit · '+(reference(row.number)||'Legacy reference'));
  const body=build('div','Loading audited changes…'),close=build('button','Close');
  close.type='button';
  const dialog=d.createElement('dialog');
  dialog.setAttribute('aria-label','Payment audit');dialog.className='cd-settings-intro';
  dialog.append(heading,body,close);d.body.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});close.onclick=()=>dialog.close();
  dialog.showModal();
  const {collection,query,where,getDocsFromServer}=sdk;
  getDocsFromServer(query(collection(db,'paymentAudit'),where('calculationId','==',row.id))).then(snap=>{
    if(!dialog.isConnected)return;
    if(!stillCurrent()){dialog.close();return;}
    const events=snap.docs.map(x=>({...x.data(),id:x.id})).sort((a,b)=>b.changedAt.toMillis()-a.changedAt.toMillis());
    const status=build('p',reconcilePayment(row,events).text);status.setAttribute('role','status');
    const list=d.createElement('ol');
    for(const e of events){
      const actor=admins.get(e.adminUid)||e.adminUid;
      list.append(build('li',[(e.status==='paid'?'Payment recorded':'Payment reversed'),money(e.amountPaise),stamp(e.changedAt)+' IST','Admin: '+actor,e.note].filter(Boolean).join(' · ')));
    }
    body.replaceChildren(status,list);
  }).catch(()=>{if(dialog.isConnected)body.textContent='Audit unavailable. Reconnect and try again.';});
  return ()=>{if(dialog.open)dialog.close();else dialog.remove();};
}
