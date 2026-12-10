const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createBarcodeLookup}=require('../barcode-lookup');
const response=(status,data,headers={})=>({status,ok:status>=200&&status<300,headers:{get:key=>headers[key]||null},json:async()=>data});
const found=()=>response(200,{status:1,product:{product_name:'Test food',quantity:'500 g'}});
const lookupWith=fetchImpl=>createBarcodeLookup({fetchImpl,wait:async()=>{},log:()=>{}});

test('User barcode 2891536521 is sent unchanged, HTTP 404/status 0 means not found, not server unavailable',async()=>{
 let requests=0;
 const lookup=lookupWith(async url=>{requests++;assert.ok(url.includes('/2891536521.json'));return response(404,{status:0});});
 await assert.rejects(()=>lookup('2891536521'),error=>error.status===404&&error.code==='PRODUCT_NOT_FOUND'&&error.lookup.upstreamStatus===404&&error.lookup.attempts===1);
 assert.equal(requests,1);
 await assert.rejects(()=>lookupWith(async()=>response(200,{status:0}))('0000000000000'),{status:404,code:'PRODUCT_NOT_FOUND'});
});
test('Transient upstream HTTP 503 retries once and successful lookups are cached/coalesced',async()=>{
 let requests=0;const logs=[];
 const lookup=createBarcodeLookup({fetchImpl:async()=>++requests===1?response(503,null):found(),wait:async()=>{},log:data=>logs.push(data)});
 const [first,concurrent]=await Promise.all([lookup('3017620422003'),lookup('3017620422003')]);
 assert.equal(requests,2);assert.equal(first.lookup.attempts,2);assert.equal(first.lookup.requestId,concurrent.lookup.requestId);assert.equal(first.product.name,'Test food');
 const cached=await lookup('3017620422003');assert.equal(requests,2);assert.equal(cached.lookup.cacheHit,true);
 assert.equal(logs[0].outcome,'OFF_SERVER_ERROR');assert.equal(logs[0].upstreamStatus,503);assert.equal(logs[1].outcome,'found');
});
test('Timeout, DNS/network, rate limit, provider server errors and invalid JSON stay distinguishable and sanitized',async()=>{
 for(const [fetchImpl,expected] of [
  [async()=>{throw new DOMException('private timeout detail','TimeoutError');},{status:504,code:'OFF_TIMEOUT',attempts:2}],
  [async()=>{throw Object.assign(Error('private network detail'),{cause:{code:'ENOTFOUND'}});},{status:503,code:'OFF_NETWORK_ERROR',attempts:2}],
  [async()=>response(429,null,{'retry-after':'37'}),{status:429,code:'OFF_RATE_LIMIT',attempts:1}],
  [async()=>response(500,null),{status:502,code:'OFF_SERVER_ERROR',attempts:2}],
  [async()=>({...response(200,null),json:async()=>{throw new DOMException('private body timeout','TimeoutError');}}),{status:504,code:'OFF_TIMEOUT',attempts:2}],
  [async()=>({...response(200,null),json:async()=>{throw Object.assign(Error('private reset'),{cause:{code:'ECONNRESET'}});}}),{status:503,code:'OFF_NETWORK_ERROR',attempts:2}],
  [async()=>({...response(200,null),json:async()=>{throw Error('private HTML response');}}),{status:502,code:'OFF_INVALID_RESPONSE',attempts:2}],
  [async()=>response(404,{unexpected:'not a product response'}),{status:502,code:'OFF_INVALID_RESPONSE',attempts:2}]
 ]){
  const logs=[];const lookup=createBarcodeLookup({fetchImpl,wait:async()=>{},log:data=>logs.push(data)});
  await assert.rejects(()=>lookup('3017620422003'),error=>{
   assert.equal(error.status,expected.status);assert.equal(error.code,expected.code);assert.equal(error.lookup.attempts,expected.attempts);assert.ok(!error.message.includes('private'));
   if(expected.code==='OFF_RATE_LIMIT')assert.equal(error.retryAfterSeconds,37);
   if(expected.code==='OFF_NETWORK_ERROR')assert.ok(['ENOTFOUND','ECONNRESET'].includes(error.lookup.networkCode));
   return true;
  });
  assert.ok(!JSON.stringify(logs).includes('private'));
 }
});
test('Unsupported non-numeric codes never reach OFF; success cache expires and failures never poison retry',async()=>{
 const invalid=lookupWith(()=>assert.fail('Invalid code reached OFF'));await assert.rejects(()=>invalid('https://example.com'),{status:400,code:'INVALID_BARCODE'});
 let time=0,calls=0;const lookup=createBarcodeLookup({fetchImpl:async()=>{calls++;return found();},now:()=>time,log:()=>{}});
 await lookup('2891536521');time=300001;await lookup('2891536521');assert.equal(calls,2);
 let available=false;const retry=lookupWith(async()=>available?found():response(503,null));await assert.rejects(()=>retry('3017620422003'),{code:'OFF_SERVER_ERROR'});available=true;assert.equal((await retry('3017620422003')).product.name,'Test food');
});
