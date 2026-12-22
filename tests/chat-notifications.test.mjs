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

test('separate settings controls persist approval but never prompt when app opens',async()=>{
  const root=new El(),settings=new El(),store=new Map();
  root.ownerDocument={createElement:()=>new El(),hidden:false};
  const network=new EventTarget();
  let grants=0, outcome='default';
  network.localStorage={getItem:(k)=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  network.Notification={permission:'default',async requestPermission(){grants++;this.permission=outcome;return outcome;}};
  const auth={currentUser:{uid:'alice'}};
  const sdk={doc:()=>[],onSnapshot:()=>()=>{}};
  const alerts=mountChatNotifications(root,{db:{},auth,sdk,role:'driver',onOpen:()=>{},network,controlsParent:settings});
  alerts.open('alice');
  assert.equal(root.children.length,1);
  const button=settings.children[0].children[1];
  assert.equal(grants,0);
  assert.equal(await alerts.requestPermission(),false);
  assert.equal(grants,1);
  assert.match(button.textContent,/Retry device alerts/);
  alerts.close();
  alerts.open('alice');
  assert.equal(grants,1);
  assert.match(button.textContent,/Retry device alerts/);
  outcome='granted';
  assert.equal(await alerts.requestPermission(),true);
  alerts.close();
  alerts.open('alice');
  assert.equal(grants,2);
  assert.equal(button.textContent,'Turn off device alerts');
  button.dispatchEvent(new Event('click'));
  alerts.close();
  alerts.open('alice');
  assert.equal(button.textContent,'Enable device alerts');
  network.Notification.permission='denied';
  assert.equal(await alerts.requestPermission(),false);
  assert.equal(grants,2);
  assert.match(settings.children[1].textContent,/browser or phone settings/);
  alerts.dispose();
  assert.equal(settings.children.length,0);
});

test('remembered chat sound waits for a gesture and can be muted before audio starts', async()=>{
  const root=new El(),store=new Map();
  root.ownerDocument={createElement:()=>new El(),hidden:false};
  const network=new EventTarget();
  let resumes=0;
  network.localStorage={getItem:(k)=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  network.AudioContext=class {
    state='suspended';
    async resume(){resumes++;this.state='running';}
    async close(){this.state='closed';}
  };
  const auth={currentUser:{uid:'alice'}};
  const sdk={doc:()=>[],onSnapshot:()=>()=>{}};
  const alerts=mountChatNotifications(root,{db:{},auth,sdk,role:'driver',onOpen:()=>{},network});
  alerts.open('alice');
  const sound=root.children[0].children[0];
  assert.equal(resumes,0);
  assert.equal(await alerts.enableSound(),true);
  assert.equal(resumes,1);
  alerts.close();
  alerts.open('alice');
  assert.equal(sound.textContent,'Mute chat sound');
  assert.equal(resumes,1);
  network.dispatchEvent(new Event('keydown'));
  await Promise.resolve();
  assert.equal(resumes,2);
  alerts.close();
  alerts.open('alice');
  sound.dispatchEvent(new Event('click'));
  network.dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.equal(resumes,2);
  assert.equal(sound.textContent,'Enable chat sound');
  alerts.close();
  alerts.open('alice');
  assert.equal(sound.textContent,'Enable chat sound');
  alerts.dispose();
});
