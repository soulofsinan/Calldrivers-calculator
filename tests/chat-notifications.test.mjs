import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inboxTracker, mountChatNotifications } from '../chat-notifications.js';

const marker=(uid,messageId,senderRole,n)=>({uid,data:{messageId,senderRole,updatedAt:{toMillis:()=>n}}});

test('first snapshot, local echoes, retries, stale snapshots, and filtered drivers do not ring',()=>{
  const next=inboxTracker('admin');
  assert.deepEqual(next([marker('alice','initial','driver',1)]),[]);
  assert.deepEqual(next([marker('alice','initial','driver',1),marker('bob','own','admin',2)]),[]);
  assert.deepEqual(next([marker('alice','live','driver',3),marker('blocked','live','driver',4)],id=>id!=='blocked'),[{uid:'alice',time:3}]);
  assert.deepEqual(next([marker('alice','initial','driver',1),marker('blocked','live','driver',4)]),[]);
});

class El extends EventTarget {
  children=[];
  append(...els){this.children.push(...els);}
  replaceChildren(...els){this.children=els;}
  setAttribute(){}
}
test('device permission requires a button click; cache and existing messages cannot pop up',async()=>{
  const root=new El();
  root.ownerDocument={createElement:()=>new El(),hidden:false};
  const network=new EventTarget();
  const grants=[];
  network.Notification={permission:'default',async requestPermission(){grants.push('prompt');return 'granted';}};
  const opened=[];
  let snapshot, stopped=false;
  const auth={currentUser:{uid:'alice'}};
  const sdk={
    doc:(_,path,uid)=>[path,uid],
    onSnapshot(ref,_,f){assert.deepEqual(ref,['chatInbox','alice']);snapshot=f;return ()=>{stopped=true;};},
  };
  const toast=mountChatNotifications(root,{db:{},auth,sdk,role:'driver',onOpen:(uid)=>opened.push(uid),network});
  toast.open('alice');
  assert.deepEqual(grants,[]);
  const incoming=(mid,role,num,fromCache=false)=>{
    const entry=marker('alice',mid,role,num);
    snapshot({id:'alice',metadata:{fromCache,hasPendingWrites:false},exists:()=>true,data:()=>entry.data});
  };
  incoming('cache','admin',1,true);
  incoming('seed','admin',2);
  const [controls,,popup]=root.children;
  assert.equal(popup.hidden,true);
  incoming('own','driver',3);
  assert.equal(popup.hidden,true);
  incoming('remote','admin',4);
  assert.equal(popup.hidden,false);
  assert.match(popup.children[0].textContent,/New private message/);
  popup.children[1].dispatchEvent(new Event('click'));
  assert.deepEqual(opened,['alice']);
  assert.deepEqual(grants,[]);
  controls.children[1].dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.deepEqual(grants,['prompt']);
  toast.close();
  assert.equal(stopped,true);
  assert.equal(root.hidden,true);
  incoming('too late','admin',5);
  assert.equal(popup.hidden,true);
});
