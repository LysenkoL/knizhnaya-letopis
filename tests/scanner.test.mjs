import assert from 'node:assert/strict';
import test from 'node:test';
import { isbnConfirmation } from '../js/scanner.js';
import { lookupIsbn, normalizeIsbn } from '../js/lookup.js';

const isbn='9780140328721';
test('one frame cannot confirm even if detector reports the same barcode twice',()=>{
  const read=isbnConfirmation();
  assert.deepEqual(read([isbn,isbn],0),{isbn:null,reading:true});
  assert.equal(read([isbn],105).isbn,isbn);
});
test('checksum, non-book labels, ambiguity and stale readings do not confirm',()=>{
  assert.equal(normalizeIsbn('9780140328720'),null);
  const read=isbnConfirmation();
  assert.equal(read([isbn],0).isbn,null);
  assert.equal(read(['5901234123457'],100).reading,false);
  assert.equal(read([isbn],200).isbn,null);
  assert.equal(read([isbn],2000).isbn,null);
  assert.equal(read([isbn,'9780439554930'],2100).isbn,null);
  assert.equal(read([isbn],2200).isbn,null);
});
test('lookup selects exact ISBN and provides metadata before image checks',async()=>{
  const oldFetch=globalThis.fetch, oldImage=globalThis.Image;
  try {
    globalThis.Image=class {set src(x){if(x) queueMicrotask(()=>this.onerror());}};
    globalThis.fetch=async (url)=>String(url).includes('googleapis')
      ? new Response(JSON.stringify({items:[
        {volumeInfo:{title:'Неподходящее издание',industryIdentifiers:[{identifier:'9780439554930'}]}},
        {volumeInfo:{title:'Нужная книга',industryIdentifiers:[{identifier:'0140328726'}]}}
      ]}),{status:200}) : new Response('',{status:404});
    const seen=[];
    const result=await lookupIsbn(isbn,null,{onMetadata:m=>seen.push(m.title)});
    assert.equal(result.title,'Нужная книга');
    assert.deepEqual(seen,['Нужная книга']);
    assert.deepEqual(result.covers,[]);
  } finally {globalThis.fetch=oldFetch;globalThis.Image=oldImage;}
});
