'use strict';
// Backup is for operational records, not credentials, admin privileges,
// ephemeral location/push subscriptions, or maintenance locks.
const crypto=require('node:crypto');
const roots=new Set(['drivers','usernames','provisionedLogins','driverAvatars','calculations','paymentAudit','trips','tripAssignments','chatInbox']);
const SAFE_ID=/^[^/\x00-\x1f]{1,256}$/;
const MAX_DOCS=25000,MAX_BYTES=64*1024*1024;
function scope(path){
 if(typeof path!=='string')return false;
 const p=path.split('/');
 if(p.some(x=>!SAFE_ID.test(x)||x==='.'||x==='..'))return false;
 if(p.length===2)return roots.has(p[0])&&(!['usernames','provisionedLogins'].includes(p[0])||/^[a-z][a-z0-9_]{2,23}$/.test(p[1]));
 return p.length===4&&((p[0]==='drivers'&&p[2]==='private'&&['identity','supplemental'].includes(p[3]))||(p[0]==='driverChats'&&['messages','media'].includes(p[2])));
}
// Explicit typed tree, rather than JSON stringify on SDK classes; exact bytes
// and Timestamp nanos survive a backup round trip.
function encode(v,sdk){
 if(v===null||typeof v==='string'||typeof v==='boolean')return v;
 if(typeof v==='number'&&Number.isFinite(v))return v;
 if(v instanceof sdk.Timestamp)return {$:'ts',s:v.seconds,n:v.nanoseconds};
 if(Buffer.isBuffer(v)||v instanceof Uint8Array)return {$:'bytes',v:Buffer.from(v).toString('base64')};
 if(v instanceof sdk.GeoPoint)return {$:'geo',lat:v.latitude,lng:v.longitude};
 if(Array.isArray(v))return {$:'arr',v:v.map(x=>encode(x,sdk))};
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return {$:'map',v:Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,encode(x,sdk)])};
 throw Error('Unsupported value in operational backup.');
}
function decode(v,sdk,depth=0){
 if(depth>40)throw Error('Invalid backup depth');
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid backup value');
 if(v.$==='ts'&&Number.isInteger(v.s)&&Number.isInteger(v.n))return new sdk.Timestamp(v.s,v.n);
 if(v.$==='bytes'&&typeof v.v==='string'&&/^[A-Za-z0-9+/]*={0,2}$/.test(v.v))return Buffer.from(v.v,'base64');
 if(v.$==='geo')return new sdk.GeoPoint(v.lat,v.lng);
 if(v.$==='arr'&&Array.isArray(v.v))return v.v.map(x=>decode(x,sdk,depth+1));
 if(v.$==='map'&&Array.isArray(v.v)){const result={};const seen=new Set();
  for(const row of v.v){if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||seen.has(row[0]))throw Error('Invalid backup field');seen.add(row[0]);Object.defineProperty(result,row[0],{value:decode(row[1],sdk,depth+1),enumerable:true,writable:true,configurable:true});}return result;}
 throw Error('Unknown backup type');
}
function parseBackup(data,project,sdk){
 if(!Buffer.isBuffer(data)||data.length>MAX_BYTES)throw Error('Backup exceeds safe restore limit');
 const b=JSON.parse(data.toString('utf8'));
 if(b.version!==1||b.project!==project||!Array.isArray(b.documents)||b.documents.length>MAX_DOCS||!Number.isSafeInteger(b.counter)||b.counter<0||b.counter>99999999)throw Error('Invalid backup manifest');
 const seen=new Set();const records=b.documents.map(d=>{
  if(!scope(d.path)||seen.has(d.path))throw Error('Invalid or repeated document path');
  seen.add(d.path);const value=decode(d.value,sdk);if(!value||Object.getPrototypeOf(value)!==Object.prototype)throw Error('Invalid record data');return {path:d.path,value};
 });
 // Never revive a trip that was in progress before a backup. Preserve it in
 // history as cancelled; the dispatcher can create a new offer deliberately.
 for(const r of records)if(r.path.startsWith('trips/')&&['offered','accepted','started'].includes(r.value.status))r.value.status='cancelled';
 return {records:records.filter(r=>!r.path.startsWith('tripAssignments/')),counter:b.counter};
}
const checksum=b=>crypto.createHash('sha256').update(b).digest('hex');
module.exports={scope,roots,encode,decode,parseBackup,checksum,MAX_DOCS,MAX_BYTES};
