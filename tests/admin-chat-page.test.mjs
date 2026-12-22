import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chatRows} from '../admin/chat-page.js';

const roster = new Map([
  ['one',{name:'Anoop',username:'anoop',status:'approved'}],
  ['two',{name:'Bina',username:'bina',status:'approved'}],
  ['admin',{name:'Admin',username:'admin',status:'approved'}],
  ['pending',{name:'Deep',username:'deep',status:'pending'}],
  ['blocked',{name:'Gopal',username:'gopal',status:'blocked'}],
]);
const inbox = new Map([
  ['one',{senderRole:'driver',messageId:'hi',updatedAt:{toMillis:()=>30}}],
  ['two',{senderRole:'admin',messageId:'old',updatedAt:{toMillis:()=>50}}],
  ['blocked',{senderRole:'driver',messageId:'wrong',updatedAt:{toMillis:()=>60}}],
]);
const opts = {
  adminUid:'admin',displayName:(x)=>x.name,isApproved:(x)=>x?.status==='approved',
  isReady:(id)=>id==='two',inbox,seen:()=>null,
};
test('admin Chat lists separate approved drivers and sorts unread latest incoming first',()=>{
  assert.deepEqual(chatRows(roster,opts).map(r=>[r.uid,r.ready,r.unread]),
    [['one',false,true],['two',true,false]]);
  assert.deepEqual(chatRows(roster,{...opts,seen:()=> 'hi'}).map(r=>[r.uid,r.unread]),
    [['two',false],['one',false]]);
});
test('admin Chat searches case-insensitive name/username, and never lists blocked or pending drivers',()=>{
  assert.deepEqual(chatRows(roster,{...opts,search:' @ANOOP '}).map(r=>r.uid),['one']);
  assert.deepEqual(chatRows(roster,{...opts,search:'bina'}).map(r=>r.uid),['two']);
  assert.deepEqual(chatRows(roster,{...opts,search:'gopal'}),[]);
  assert.deepEqual(chatRows(roster,{...opts,search:'Deep'}),[]);
});
