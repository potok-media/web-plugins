import test from 'node:test';
import assert from 'node:assert/strict';
import { PotokSDK as sdk } from 'potok-sdk';
import { search } from '../data/search.js';
import * as config from '../utils/config.js';

const source = host => ({type:'jacred',url:`https://${host}.test`,apiKey:''});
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
  await config.saveSource({...source('indexer'),type:'prowlarr'});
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

test('a failed source never falls back to another saved server',async()=>{
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test'};
  local.set('torrentSearchSources',JSON.stringify([source('first'),source('second')]));
  const calls=[];
  sdk.http.request=async({url})=>{calls.push(url);return {status:503};};
  await assert.rejects(search(query),e=>/JacRed.*503/.test(e.message));
  assert.deepEqual(calls,['https://first.test/api/v1.0/torrents?search=Example']);
});

test('removing the last source overrides legacy settings and revokes its key', async () => {
  local.set('jacredURL','https://custom.test');
  local.set('jacredApiKey','private');
  assert.deepEqual(await config.resolveSource(),{...source('custom'),apiKey:'private'});
  await config.saveSource(null);
  assert.equal(await config.resolveSource(),null);
  assert.ok(!local.get('jacredApiKey'));
});

test('old lists use just the first active source and still merge duplicate hashes', async () => {
  sdk.runtime.context.config={torrentBackend:'torrentgo',torrentGoURL:'https://player.test'};
  local.set('torrentSearchSources',JSON.stringify([{...source('off'),enabled:false},source('first'),source('second')]));
  const calls=[],progress=[];
  sdk.http.request=async ({url})=>{
    calls.push(url);
    return {status:200,data:[row,row]};
  };
  const rows=await search(query,items=>progress.push(items));
  assert.deepEqual(calls,['https://first.test/api/v1.0/torrents?search=Example']);
  assert.equal(progress[0].length,1);
  assert.equal(rows.length,1);
  await config.saveSource(null);
  assert.equal(local.has('torrentSearchSources'),false);
  await assert.rejects(search(query),{reason:'setup'});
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
