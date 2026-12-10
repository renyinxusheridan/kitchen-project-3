const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const serverless = require('serverless-http');
const { createCaptureRouter, sanitizeDrafts, promptFor } = require('../captures');
const database = require('../db');
const { memoryDatabase } = require('./memory-db.cjs');
const memory=memoryDatabase();
database.getDatabase=async()=>memory.db;database.withTransaction=work=>memory.transact(work);
const { createApp }=require('../app');
const env={GEMINI_API_KEY:'private-test-key',GEMINI_MODEL:'gemini-3.5-flash-lite'};
function event(path,method='GET',body,headers={}) {return {httpMethod:method,path,headers:{...(body ? {'content-type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):null,isBase64Encoded:false};}
function capture(fetchImpl,config=env){const app=express();app.use(express.json({limit:'4300kb'}),createCaptureRouter({env:config,fetchImpl}));return serverless(app);}
const input={kind:'photo',mimeType:'image/jpeg',data:Buffer.from('test image fixture').toString('base64')};
const okay=data=>({ok:true,json:async()=>data});
const extraction=items=>okay({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({items})}]}}]});

test('Capture configuration never exposes keys, missing configuration makes no AI requests',async()=>{
 const handle=capture(()=>assert.fail('No key must make no request'),{});
 const status=await handle(event('/status'),{});assert.equal(JSON.parse(status.body).configured,false);assert.ok(!status.body.includes('private-test-key'));
 const result=await handle(event('/extract','POST',input),{});assert.equal(result.statusCode,503);assert.match(result.body,/manual entry/);
});
test('Each extraction verifies the chosen model and sends independent content with a server-only key',async()=>{
 const requests=[];
 const handle=capture(async(url,options)=>{requests.push({url,options});return url.endsWith(':generateContent')?extraction([{name:'Oat milk',quantity:2,unit:'cartons',uncertainFields:[]}]):okay({supportedGenerationMethods:['generateContent']});});
 for(let i=0;i<2;i++){const result=await handle(event('/extract','POST',input),{});assert.equal(result.statusCode,200);assert.equal(JSON.parse(result.body).items[0].quantity,2);assert.ok(!result.body.includes(env.GEMINI_API_KEY));}
 assert.equal(requests.length,3);
 for(const req of requests){assert.ok(req.url.includes(env.GEMINI_MODEL));assert.ok(!req.url.includes(env.GEMINI_API_KEY));assert.equal(req.options.headers['x-goog-api-key'],env.GEMINI_API_KEY);}
 for(const req of requests.filter(req=>req.options.body)){const body=JSON.parse(req.options.body);assert.equal(body.contents.length,1);assert.equal(body.contents[0].parts.length,1);assert.ok(!body.history);assert.ok(!body.cachedContent);}
});
test('Uncertain fields stay blank; photo cannot acquire fabricated expiry, storage or category',()=>{
 const [draft]=sanitizeDrafts({items:[{name:'Guess',quantity:8,unit:'bags',expiryDate:'2028-12-01',storage:'Fridge',category:'Fruit',uncertainFields:['name','quantity'],sourceText:'visible label'}]},'photo');
 assert.equal(draft.name,'');assert.equal(draft.quantity,'');assert.equal(draft.expiryDate,'');assert.equal(draft.storage,'');assert.equal(draft.category,'');assert.equal(draft.sourceText,'visible label');
 const [voice]=sanitizeDrafts({items:[{name:'mandarins',quantity:1,unit:'bag',packageSize:'containing 8 mandarins',storage:'My cool drawer',expiryDate:'2027-02-30',sourceText:'1 bag containing 8 mandarins'}]},'voice');
 assert.equal(voice.quantity,1);assert.equal(voice.unit,'bag');assert.equal(voice.packageSize,'containing 8 mandarins');assert.equal(voice.expiryDate,'');assert.ok(voice.uncertainFields.includes('expiryDate'));assert.equal(voice.storage,'My cool drawer');
 assert.match(promptFor('voice'),/never 8 bags/);assert.match(promptFor('voice'),/incomplete\/relative\/ambiguous dates stay null/);
});
test('Quota, authorization, unsupported model, provider failures and malformed AI results are sanitized without model substitution',async()=>{
 for(const code of [429,401,403,404,500]){
  const calls=[];const handle=capture(async url=>{calls.push(url);return {ok:false,status:code,json:async()=>({error:env.GEMINI_API_KEY})};});
  const result=await handle(event('/extract','POST',input),{});assert.equal(result.statusCode,code===429?429:503);assert.ok(!result.body.includes(env.GEMINI_API_KEY));assert.equal(calls.length,1);assert.match(result.body,/manual entry/);
 }
 const unsupported=capture(async()=>okay({supportedGenerationMethods:['embedContent']}));assert.equal((await unsupported(event('/extract','POST',input),{})).statusCode,503);
 for(const data of [{candidates:[]},{candidates:[{finishReason:'MAX_TOKENS'}]},{candidates:[{finishReason:'STOP',content:{parts:[{text:'bad json'}]}}]}]){
  const handle=capture(async url=>url.endsWith(':generateContent')?okay(data):okay({supportedGenerationMethods:['generateContent']}));assert.equal((await handle(event('/extract','POST',input),{})).statusCode,502);
 }
});
test('Capture validation rejects oversized, unsupported and malformed media before provider access',async()=>{
 const handle=capture(()=>assert.fail('Invalid media must not be sent'));
 for(const body of [{...input,kind:'other'},{...input,mimeType:'image/svg+xml'},{...input,data:'bad <image>'},{...input,data:''}])assert.equal((await handle(event('/extract','POST',body),{})).statusCode,400);
 assert.equal((await handle(event('/extract','POST',{...input,data:Buffer.alloc(3*1024*1024+1).toString('base64')}),{})).statusCode,413);
});
test('Barcode lookup yields useful product data without stock writes, supports not found/QR/lookup failures',async()=>{
 const handle=capture(async()=>okay({status:1,product:{product_name:'Custom Milk',brands:'Example',quantity:'1 L',image_front_url:'https://images.openfoodfacts.org/fixture.jpg',ingredients_text:'Oats, water'}}));
 const result=await handle(event('/barcode/3017620422003'),{});assert.equal(result.statusCode,200);assert.equal(JSON.parse(result.body).product.packageSize,'1 L');
 assert.equal((await handle(event('/barcode/https%3A%2F%2Fexample.com'),{})).statusCode,400);
 assert.equal((await capture(async()=>okay({status:0}))(event('/barcode/3017620422003'),{})).statusCode,404);
 assert.equal((await capture(async()=>{throw Error('secret provider detail');})(event('/barcode/3017620422003'),{})).statusCode,503);
});
test('Confirmed inventory saves use existing validation and transactions, with durable idempotency under concurrency and lost responses',async()=>{
 memory.reset({});const handle=serverless(createApp());
 const key='f0b003b7-499e-4d72-b519-87a3cabcfe70';const headers={'idempotency-key':key};
 const body={name:'My special mandarins',quantity:1,unit:'bag',packageSize:'containing 8 mandarins',categoryId:null,storageId:null,expiryDate:null};
 const submit=()=>handle(event('/api/ingredients','POST',body,headers),{});
 const results=await Promise.all([submit(),submit(),submit()]);assert.ok(results.every(r=>r.statusCode===201));
 const id=JSON.parse(results[0].body)._id;assert.ok(results.every(r=>JSON.parse(r.body)._id===id));assert.equal(memory.snapshot().ingredients.length,1);assert.equal(memory.snapshot().capture_receipts.length,1);
 assert.equal((await handle(event('/api/ingredients','POST',{...body,quantity:8},headers),{})).statusCode,409);
 assert.equal((await handle(event('/api/ingredients','POST',{...body,quantity:0},{'idempotency-key':'1'.repeat(36)}),{})).statusCode,400);
 memory.failWrite('capture_receipts');const second={...headers,'idempotency-key':'f0b003b7-499e-4d72-b519-87a3cabcfe71'};
 assert.equal((await handle(event('/api/ingredients','POST',body,second),{})).statusCode,500);assert.equal(memory.snapshot().ingredients.length,1);
 assert.equal((await handle(event('/api/ingredients','POST',body,second),{})).statusCode,201);assert.equal(memory.snapshot().ingredients.length,2);
});
test('Project 3 refuses Project 2 database before any MongoClient is created',()=>{
 const connection=database.createDatabaseConnection({Client:class{constructor(){assert.fail('Must not connect');}},env:{MONGODB_URI:'mongodb://example.invalid',DB_NAME:'kitchen_app'}});
 assert.throws(()=>connection.getDatabase(),{code:'PROJECT2_DATABASE_BLOCKED'});
});
