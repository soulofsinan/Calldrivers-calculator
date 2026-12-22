import test from 'node:test';
import assert from 'node:assert/strict';
import C from '../functions/backup-core.js';
class Timestamp{constructor(seconds,nanoseconds){this.seconds=seconds;this.nanoseconds=nanoseconds;}}
class GeoPoint{constructor(latitude,longitude){this.latitude=latitude;this.longitude=longitude;}}
const sdk={Timestamp,GeoPoint};
test('backup serializes exact bytes, timestamp nanos, nested values and geolocation',()=>{
 const original={data:Buffer.from('synthetic'),date:new Timestamp(42,900),geo:new GeoPoint(1,2),list:[1,null,false,{text:'a'}]};
 assert.deepEqual(C.decode(C.encode(original,sdk),sdk),original);
 assert.equal(C.checksum(Buffer.from('x')).length,64);
});
test('restore allows only scoped data and never revives active assignment',()=>{
 const build=(docs,project='demo')=>Buffer.from(JSON.stringify({version:1,project,counter:7,documents:docs.map(([path,value])=>({path,value:C.encode(value,sdk)}))}));
 const backup=build([['drivers/abc',{status:'approved'}],['trips/one',{status:'started'}],['tripAssignments/abc',{tripId:'one'}],['driverChats/abc/messages/1',{text:'test'}],['paymentAudit/a',{amountPaise:10}]]);
 const out=C.parseBackup(backup,'demo',sdk);
 assert.equal(out.counter,7);assert.equal(out.records.length,4);assert.equal(out.records.find(x=>x.path==='trips/one').value.status,'cancelled');
 for(const path of ['admins/root','adminInvites/any','pushDevices/u/tokens/t','drivers/u/private/unknown','maintenance/dataReset','counters/calculations','usernames/_schema'])assert.throws(()=>C.parseBackup(build([[path,{}]]),'demo',sdk),/path/);
 assert.throws(()=>C.parseBackup(build([['drivers/a',{}],['drivers/a',{}]]),'demo',sdk),/repeated/);
 assert.throws(()=>C.parseBackup(backup,'other',sdk),/manifest/);
});
