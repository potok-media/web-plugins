import test from 'node:test';
import assert from 'node:assert/strict';
import { PotokSDK as sdk } from 'potok-sdk';
import { search } from '../data/search.js';
import * as config from '../utils/config.js';

const source = host => ({type:'jacred',url:`https://${host}.test`,enabled:true,apiKey:''});
const query = {title:'Example'};
const row = {title:'Example',magnet:`magnet:?xt=urn:btih:${'a'.repeat(40)}`};
let local;
test.beforeEach(() => {
  local = new Map();
  sdk.runtime.context.config = {};
  sdk.storage.local = {
    getItem:async k => local.get(k) ?? null,
    setItem:async (k,v) => local.set(k,v),
    removeItem:async k => local.delete(k),
  };
});

test('unconfigured search names both missing settings without HTTP', async () => {
  let requests=0;
  sdk.http.request=async () => {requests++;return {status:200,data:[]};};
  await assert.rejects(search(query), e=>e.reason==='setup' && e.missingSearch && e.missingPlayer);
  assert.equal(requests,0);
});

test('an incomplete service is named and prevents requests',async()=>{
  sdk.runtime.context.config={torrentBackend:'torbox'};
  await config.saveSources([{...source('indexer'),type:'prowlarr'}]);
  await assert.rejects(search(query),e=>e.reason==='setup' && /Prowlarr/.test(e.message) && /TorBox/.test(e.message));
});

test('a saved player address can be cleared without reusing the host snapshot',async()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://old.test'};
  const {loadForm} = await import('../settings/form.js');
  const form=await loadForm();
  form.edit('torrentGoURL','');
  assert.equal(await form.commit(),undefined);
  assert.equal(await config.resolveTorrUrl(),'');
});

test('connection checks retain the service and safe HTTP status', async()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test'};
  sdk.http.request=async()=>{throw Error('HTTP 503 secret');};
  const {checkConnection}=await import('../utils/status.js');
  const result=await checkConnection();
  assert.equal(result.online,false);
  assert.equal(result.issue.service,'torrentgo');
  assert.equal(result.issue.status,503);
  assert.doesNotMatch(JSON.stringify(result),/secret/);
});

test('all failures are reported together, without returning empty results',async()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test'};
  await config.saveSources([source('first'),source('second')]);
  sdk.http.request=async({url})=>({status:url.includes('first.test') ? 503 : 401});
  await assert.rejects(search(query),e=>/JacRed #1.*503/.test(e.message) && /JacRed #2.*401/.test(e.message));
});

test('removing the last source overrides legacy settings and revokes its key', async () => {
  local.set('jacredURL','https://custom.test');
  local.set('jacredApiKey','private');
  assert.deepEqual(await config.resolveSources(),[{...source('custom'),apiKey:'private'}]);
  await config.saveSources([]);
  assert.deepEqual(await config.resolveSources(),[]);
  assert.ok(!local.get('jacredApiKey'));
});

test('parallel search keeps partial results, ignores disabled sources and merges duplicate hashes', async () => {
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test'};
  await config.saveSources([source('first'),source('second'),source('third'),{...source('off'),enabled:false}]);
  const calls=[],warnings=[],progress=[];
  let finish;
  sdk.http.request=async ({url})=>{
    calls.push(url);
    if(url.includes('first.test')) return new Promise(resolve=>{finish=resolve;});
    if(url.includes('second.test')) return {status:403,data:'private'};
    return {status:200,data:[row]};
  };
  const pending=search(query,rows=>progress.push(rows),e=>warnings.push(e));
  await new Promise(setImmediate);
  assert.equal(calls.length,3);
  assert.equal(progress[0].length,1);
  finish({status:200,data:[row]});
  assert.equal((await pending).length,1);
  assert.equal(warnings.length,1);
  assert.match(warnings[0].service,/JacRed.*2/);
  assert.equal(warnings[0].reason,'auth');
  assert.doesNotMatch(warnings[0].message,/private/);
});

test('JacRed distinguishes a valid empty result from malformed success and service errors',async ()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test',jacredURL:'https://custom.test'};
  for(const [data,reason] of [[{error:'private'},'invalid'],[{results:{}},'invalid'],['<html>','invalid'],[[{}],'invalid']]){
    sdk.http.request=async()=>({status:200,data});
    await assert.rejects(search(query),e=>e.service==='JacRed' && e.reason===reason && !e.message.includes('private'));
  }
  sdk.http.request=async()=>({status:200,data:[]});
  assert.deepEqual(await search(query),[]);
});

test('Web SDK exceptions retain service and status without disclosing response text', async()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test',jacredURL:'https://custom.test'};
  for(const [message,reason] of [['HTTP 403','auth'],['HTTP_401','auth'],['HTTP 429','limit'],['request timed out','timeout'],['http-direct denied','permission'],['private','network']]){
    sdk.http.request=async()=>{throw Error(message);};
    await assert.rejects(search(query),e=>e.service==='JacRed' && e.reason===reason && !e.message.includes('private'));
  }
});
