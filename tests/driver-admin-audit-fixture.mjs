import {collection,doc,serverTimestamp,writeBatch} from 'firebase/firestore';
import {queueDriverAdminEvent} from '../admin/driver-admin-audit.js';
export function auditPatch(db,batch,driverUid,adminUid,action,patch){
  return queueDriverAdminEvent(batch,{db,sdk:{doc,collection,serverTimestamp},driverUid,adminUid,action},patch);
}
export function auditUpdate(db,driverUid,adminUid,action,patch){
  const batch=writeBatch(db);
  batch.update(doc(db,'drivers',driverUid),auditPatch(db,batch,driverUid,adminUid,action,patch));
  return batch.commit();
}
