import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, readBackup, decodeBackupMedia } from '../js/backup.js';

const input = [
  {id:'yes',title:'Available clip',audioFile:'local-audio',coverFile:'local-cover'},
  {id:'remote',title:'Drive only',drive:{audioId:'remote-audio'}},
  {id:'broken',title:'Broken ref',audioFile:'missing-audio'},
  {id:'deleted',deleted:true,audioFile:'deleted-audio'},
];
test('copy explicitly reports missing recordings and does not embed deleted audio',async () => {
  const mock = {
    getFileBlob:async id => id==='local-audio'?new Blob(['audio'],{type:'audio/webm'}):id==='local-cover'?new Blob(['cover'],{type:'image/jpeg'}):null,
    publicBook:({audioFile,coverFile,...rest})=>rest,
    blobToDataUrl:async b=>'data:'+b.type+';base64,'+Buffer.from(await b.arrayBuffer()).toString('base64'),
  };
  const out=await makeBackup(input,[],mock);
  assert.deepEqual(out.media.audio,{expected:3,embedded:1,missing:2});
  assert.deepEqual(out.media.cover,{expected:1,embedded:1,missing:0});
  assert.equal(out.books.filter(b=>b.audioData).length,1);
  assert.equal(readBackup(JSON.stringify(out)).version,1);
  assert.equal(await (await decodeBackupMedia(out.books[0].audioData,'audio')).text(),'audio');
});
test('legacy v1 parses, but an import never fetches an external or non-media URL', async () => {
  assert.deepEqual(readBackup('{"app":"knizhnaya-letopis","version":1,"books":[]}').books,[]);
  assert.throws(()=>readBackup('{"app":"knizhnaya-letopis","version":1,"books":[{}]}'));
  assert.equal(await decodeBackupMedia('https://example.test/voice.mp3','audio'),null);
  assert.equal(await decodeBackupMedia('data:text/html;base64,YQ==','cover'),null);
});
