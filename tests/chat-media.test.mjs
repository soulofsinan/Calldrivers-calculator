import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ATTACHMENT, validMedia, startChatRecording, RECORD_LIMIT_MS} from '../chat-media.js';

test('only approved media types and byte sizes pass',()=>{
  assert.equal(validMedia('photo','image/jpeg',ATTACHMENT.photo.limit),true);
  assert.equal(validMedia('photo','image/jpeg',ATTACHMENT.photo.limit+1),false);
  assert.equal(validMedia('photo','image/svg+xml',45),false);
  assert.equal(validMedia('voice','audio/webm',ATTACHMENT.voice.limit),true);
  assert.equal(validMedia('voice','video/webm',200),false);
  assert.equal(validMedia('__proto__','audio/webm',200),false);
});

function emulated(){
  let state={prompts:0,stops:0,recordings:0};
  class Recorder extends EventTarget{
    static isTypeSupported(m){return m==='audio/webm;codecs=opus';}
    constructor(_,options){super();this.mimeType=options.mimeType;this.state='inactive';}
    start(){this.state='recording';state.recordings++;}
    stop(){
      this.state='inactive';
      const e=new Event('dataavailable');e.data=new Blob(['synthetic audio']);this.dispatchEvent(e);
      this.dispatchEvent(new Event('stop'));
    }
  }
  const network={MediaRecorder:Recorder,navigator:{mediaDevices:{async getUserMedia(){
    state.prompts++;let stopped=false;
    return {getTracks:()=>[{stop(){if(!stopped)state.stops++;stopped=true;}}]};
  }}}};
  return {state,network};
}
test('captures only on explicit start and stops tracks at maximum duration',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {state,network}=emulated();
  const staged=[];
  assert.equal(state.prompts,0);
  await startChatRecording(network,{stillActive:()=>true,onReady:b=>staged.push(b),onError:assert.fail});
  assert.equal(state.prompts,1);
  assert.equal(staged.length,0);
  t.mock.timers.tick(RECORD_LIMIT_MS);
  assert.equal(state.stops,1);
  assert.equal(staged[0].type,'audio/webm');
});
test('permission response after close stops the acquired tracks without recording',async()=>{
  const {state,network}=emulated();
  const result=await startChatRecording(network,{stillActive:()=>false,onReady:assert.fail,onError:assert.fail});
  assert.equal(result,null);
  assert.equal(state.stops,1);
  assert.equal(state.recordings,0);
});
