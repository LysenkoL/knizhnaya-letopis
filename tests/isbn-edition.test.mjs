import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { lookupIsbn, normalizeIsbn, sameWork } from '../js/lookup.js';

const isbnA = '9780140328721', isbnB = '9780439554930';
const cover = 'https://covers.openlibrary.org/b/isbn/' + isbnA + '-L.jpg?default=false';
const app = await fs.readFile(new URL('../js/app.js', import.meta.url), 'utf8');
const range = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const edition = range('const editionFields', '// ----- сканер -----');
function context(result, confirm, extras = {}) {
  const img = {type:'blob'}, voice = {type:'blob'};
  const draft = {title:'Книга A', author:'Автор A', isbn:isbnA, pages:'', cover:img, audio:voice, note:'Своё', candidates:[]};
  const globals = {
    draft, isbnAttempt:0, location:{hash:'#/add'}, nodes:{}, normalizeIsbn,
    confirmModal:confirm, sync:{}, renderCoverBlock:()=>{}, renderForm:()=>{}, checkDuplicate:async()=>{},
    storedIsbn:()=>{}, updateSaveState:()=>{}, navigator:{}, window:{scrollTo:()=>{}},
    lookupIsbn:async()=>result, ...extras,
  };
  const make = new Function('scope', 'with(scope){const $=key=>scope.nodes[key]??={};'+edition+'\nreturn findByIsbn;}');
  return {draft, img, voice, search: make(globals), globals};
}

test('changing editions leaves ISBN and prior metadata untouched until confirmation', async () => {
  let decision;
  const c=context({found:true,title:'Книга B', author:'Автор B', pages:123,covers:['https://example.test/cover']},
    ()=>new Promise(resolve=>decision=resolve));
  const pending=c.search(isbnB);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.draft.isbn,isbnA);
  assert.equal(c.draft.title,'Книга A');
  assert.equal(c.draft.pages,'');
  decision(false);
  await pending;
  assert.equal(c.draft.isbn,isbnA);
  assert.equal(c.draft.isbnInput,null);
  assert.equal(c.draft.cover,c.img);
  assert.equal(c.draft.audio,c.voice);
});

test('confirmed edition changes bibliographic fields together, preserving photo, voice and note', async () => {
  const c=context({found:true,title:'Книга B',author:'Автор B',pages:123,covers:['https://example.test/cover']}, async()=>true);
  await c.search(isbnB);
  assert.deepEqual([c.draft.isbn,c.draft.title,c.draft.author,c.draft.pages],[isbnB,'Книга B','Автор B',123]);
  assert.equal(c.draft.cover,c.img);
  assert.equal(c.draft.audio,c.voice);
  assert.equal(c.draft.note,'Своё');
});

test('cover without book title is discoverable and applied in a blank form', async () => {
  const c=context({found:false,covers:[cover]},async()=>true);
  Object.assign(c.draft,{isbn:'',title:'',author:'',cover:null,audio:null});
  await c.search(isbnA);
  assert.equal(c.draft.cover.url,cover);
  assert.equal(c.draft.title,'');
});

test('exact cover results survive absence of metadata and server fallback is independently tried', async () => {
  const savedFetch=globalThis.fetch, savedImage=globalThis.Image;
  try {
    let direct = true, title = false;
    globalThis.Image=class {
      set src(url) { if (url) queueMicrotask(() => {
        if ((direct && url === cover) || url === 'https://example.test/fallback') {
          this.naturalHeight=120; this.naturalWidth=90; this.onload();
        } else this.onerror();
      }); }
    };
    globalThis.fetch=async url => title && String(url).includes('googleapis')
      ? new Response(JSON.stringify({items:[{volumeInfo:{title:'Книга A',authors:['Автор A'],industryIdentifiers:[{identifier:isbnA}]}}]}))
      : new Response('',{status:404});
    const onlyCover=await lookupIsbn(isbnA,null);
    assert.equal(onlyCover.found,false);
    assert.deepEqual(onlyCover.covers,[cover]);
    let calls=0;
    title=true;direct=false;
    const fallback=await lookupIsbn(isbnA,async()=> {
      calls++;
      return {title:'Книга A',author:'Автор A',cover:'https://example.test/fallback'};
    });
    assert.equal(calls,1);
    assert.equal(fallback.title,'Книга A');
    assert.deepEqual(fallback.covers,['https://example.test/fallback']);
    const wrong = await lookupIsbn(isbnA,async()=>({title:'Книга A',author:'Автор B',cover:'https://example.test/fallback'}));
    assert.deepEqual(wrong.covers,[]);
  } finally {globalThis.fetch=savedFetch;globalThis.Image=savedImage;}
});

test('a later local title search cannot be overwritten by an older request',async()=>{
  const norm=range('function normTitle(', 'function readingLine(');
  const local=range('async function checkText(', 'routes.check =');
  const box={innerHTML:'',isConnected:true};
  let first, calls=0;
  const fn=new Function('db','$','normalizeIsbn','ic','nBooks','readingsHtml','esc','hydrateCovers',
    'let checkRequest=0;'+norm+local+'return checkText;')(
    {getAll:()=>++calls===1?new Promise(r=>first=r):Promise.resolve([{title:'Новый ответ'}])},
    ()=>box,()=>null,()=>'',()=>'',rows=>rows[0].title,x=>x,()=>{});
  const old=fn('Старая');
  await fn('Новый');
  first([{title:'Старая карточка'}]);
  await old;
  assert.ok(box.innerHTML.includes('Новый ответ'));
});

test('same title without verified matching authors is merely a title match; sheet music is not ISBN',()=>{
  assert.equal(sameWork({title:'Однажды',author:'A B'},{title:'Однажды',author:'B, A'}),true);
  assert.equal(sameWork({title:'Однажды',author:'A B'},{title:'Однажды',author:'C D'}),false);
  assert.equal(sameWork({title:'Однажды',author:''},{title:'Однажды',author:''}),false);
  assert.equal(normalizeIsbn('9790000000001'),null);
});
