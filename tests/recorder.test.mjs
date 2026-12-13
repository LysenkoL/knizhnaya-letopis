import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
const segment = js.split('// ----- голосовая запись -----\n')[1].split('function renderRecBlock()')[0];

function fixture() {
  return new Function(`
    let draft={title:'Первая'}, location={hash:'#/first'}, requests=[], releases=0, recorders=[];
    const navigator={mediaDevices:{getUserMedia:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))}};
    class MediaRecorder {
      constructor(){this.state='inactive';recorders.push(this)}
      start(){this.state='recording'}
      stop(){this.state='inactive'}
    }
    const setInterval=()=>0, clearInterval=()=>{}, setTimeout=()=>0, clearTimeout=()=>{};
    ${segment}
    function renderRecBlock(){}
    return {startRecording,stopRecording,recordingBusy,requests,
      approve:()=>requests.shift().resolve({getTracks:()=>[{stop:()=>releases++}]}),
      navigate:()=>{draft={title:'Вторая'};location.hash='#/second'},
      released:()=>releases, recording:()=>recorders.at(-1), audio:()=>draft.audio,
      error:()=>draft.recError};
  `)();
}

test('repeated taps do not duplicate requests; stream approved after leaving is released',async()=>{
  const f=fixture(), pending=f.startRecording();
  await f.startRecording();
  assert.equal(f.requests.length,1);
  f.navigate();
  assert.equal(await f.stopRecording(true),true);
  f.approve(); await pending;
  assert.equal(f.released(),1);
  assert.equal(f.recordingBusy(),false);
  assert.equal(f.audio(),undefined);
});

test('Stop waits for the final media chunk and releases the track',async()=>{
  const f=fixture(), pending=f.startRecording();
  f.approve(); await pending;
  const stopped=f.stopRecording(false);
  assert.equal(f.released(),0);
  f.recording().ondataavailable({data:new Blob(['голос'])});
  f.recording().onstop();
  assert.equal(await stopped,true);
  assert.equal(await f.audio().blob.text(),'голос');
  assert.equal(f.released(),1);
});

test('microphone rejection is reported and does not leave a request',async()=>{
  const f=fixture(), pending=f.startRecording();
  f.requests.shift().reject({name:'NotAllowedError'});
  await pending;
  assert.equal(f.recordingBusy(),false);
  assert.match(f.error(),/Нет доступа/);
});
