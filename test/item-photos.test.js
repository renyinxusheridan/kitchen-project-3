const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const {ObjectId}=require('mongodb');
const {memoryDatabase}=require('./memory-db.cjs');
const memory=memoryDatabase(),database=require('../db');database.getDatabase=async()=>memory.db;database.withTransaction=work=>memory.transact(work);
const handle=require('serverless-http')(require('../app').createApp(),{binary:['image/jpeg']});
const {MAX_PHOTO_BYTES}=require('../item-photos');
const jpeg=readFileSync(require('node:path').join(__dirname,'fixtures/item-photo.jpg'));
const alternate=Buffer.concat([jpeg.subarray(0,-2),Buffer.from([255,254,0,3,42]),jpeg.subarray(-2)]);
const photo=bytes=>({mimeType:'image/jpeg',data:bytes.toString('base64')});
async function request(path,method='GET',body,key){const url=new URL(path,'http://localhost');const r=await handle({httpMethod:method,path:url.pathname,queryStringParameters:Object.fromEntries(url.searchParams),headers:{'content-type':'application/json',...(key?{'idempotency-key':key}:{})},body:body===undefined?null:JSON.stringify(body),isBase64Encoded:false},{});return {status:r.statusCode,body:r.body&&r.headers['content-type']?.startsWith('application/json')?JSON.parse(r.body):r.body,headers:r.headers,binary:r.isBase64Encoded};}
const input={name:'Photo test milk',quantity:1,unit:'box',storageId:null,categoryId:null,expiryDate:null};
const plan={name:'Photo test plan',plannedQuantity:1,unit:'bag',categoryId:null};
function reset(){memory.reset({ingredients:[],shopping_items:[],categories:[],item_photos:[]});}
async function create(body={}){const r=await request('/api/ingredients','POST',{...input,...body});assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
async function image(url,bytes=jpeg){const r=await request(url);assert.equal(r.status,200);assert.equal(r.headers['content-type'],'image/jpeg');assert.equal(r.headers['x-content-type-options'],'nosniff');assert.deepEqual(Buffer.from(r.body,r.binary?'base64':'utf8'),bytes);return r;}

test('Item photos persist separately from batches and lists expose only durable versioned URLs',async()=>{
 reset();const record=await create({photo:photo(jpeg)});assert.match(record.photoUrl,/^\/api\/item-photos\//);assert.equal(record.photo,undefined);assert.equal(record.batches[0].photoVersion,undefined);assert.equal(memory.snapshot().item_photos.length,1);
 await image(record.photoUrl);const reloaded=(await request('/api/ingredients')).body.ingredients[0];assert.equal(reloaded.photoUrl,record.photoUrl);await image(reloaded.photoUrl);
 assert.equal((await request('/api/item-photos/not-an-id?v=bad')).status,404);
});

test('Replacement and removal are atomic, and photo-only edits leave every batch untouched',async(t)=>{
 reset();const record=await create({photo:photo(jpeg)});const before=memory.snapshot().ingredients[0].batches;
 t.mock.method(console,'error',()=>{});memory.failWrite('ingredients',new ObjectId(record._id));
 assert.equal((await request('/api/ingredients/'+record._id+'/photo','PATCH',{photo:photo(alternate)})).status,500);await image(record.photoUrl);assert.deepEqual(memory.snapshot().ingredients[0].batches,before);
 const changed=await request('/api/ingredients/'+record._id+'/photo','PATCH',{photo:photo(alternate)});assert.equal(changed.status,200);assert.notEqual(changed.body.photoUrl,record.photoUrl);await image(changed.body.photoUrl,alternate);assert.deepEqual(memory.snapshot().ingredients[0].batches,before);
 const omitted=await request('/api/ingredients/'+record._id,'PUT',{...input,quantity:2});assert.equal(omitted.body.photoUrl,changed.body.photoUrl);
 const removed=await request('/api/ingredients/'+record._id+'/photo','PATCH',{photo:null});assert.equal(removed.status,200);assert.equal(removed.body.photoUrl,null);assert.equal(memory.snapshot().item_photos.length,0);assert.equal((await request(changed.body.photoUrl)).status,404);
});

test('Invalid or oversized replacements never remove the existing saved photo',async()=>{
 reset();const record=await create({photo:photo(jpeg)});
 for(const bad of ['https://example.com/photo.jpg',{mimeType:'image/svg+xml',data:'PHN2Zz4='},{mimeType:'image/jpeg',data:'bad'},photo(Buffer.alloc(MAX_PHOTO_BYTES+1))]){
  const r=await request('/api/ingredients/'+record._id+'/photo','PATCH',{photo:bad});assert.equal(r.status,400);await image(record.photoUrl);
 }
 assert.equal((await request('/api/ingredients/'+record._id+'/photo','PATCH',{})).status,400);
});

test('Unlinked planned photos move durably with a purchase, without being stored on its batch',async()=>{
 reset();const created=await request('/api/shopping-items','POST',{...plan,photo:photo(jpeg)});assert.equal(created.status,201);const item=created.body;await image(item.photoUrl);assert.equal(memory.snapshot().ingredients.length,0);
 await request('/api/shopping-items/'+item._id+'/picked-up','PATCH',{pickedUp:true});const transfer=await request('/api/shopping-items/transfer','POST',{items:[{shoppingItemId:item._id,quantity:1,unit:'bag',storageId:null,matchMode:'auto'}]});assert.equal(transfer.body.recorded,1);
 const stock=(await request('/api/ingredients')).body.ingredients[0];assert.notEqual(stock.photoUrl,item.photoUrl);await image(stock.photoUrl);assert.equal(stock.batches[0].photoVersion,undefined);assert.equal(memory.snapshot().shopping_items.length,0);assert.equal(memory.snapshot().item_photos.length,1);
});

test('Linked Shopping List photo edits share the inventory photo and preserve stock and planned quantities',async()=>{
 reset();const record=await create({photo:photo(jpeg)}),before=memory.snapshot().ingredients[0].batches;
 const created=await request('/api/shopping-items','POST',{...plan,ingredientId:record._id});assert.equal(created.status,201);assert.equal(created.body.photoUrl,record.photoUrl);
 const changed=await request('/api/shopping-items/'+created.body._id+'/photo','PATCH',{photo:photo(alternate)});assert.equal(changed.status,200);assert.equal(changed.body.plannedQuantity,1);await image(changed.body.photoUrl,alternate);
 const stock=(await request('/api/ingredients')).body.ingredients[0];assert.equal(stock.photoUrl,changed.body.photoUrl);assert.deepEqual(memory.snapshot().ingredients[0].batches,before);
 const removed=await request('/api/shopping-items/'+created.body._id+'/photo','PATCH',{photo:null});assert.equal(removed.body.photoUrl,null);assert.equal((await request('/api/ingredients')).body.ingredients[0].photoUrl,null);
});

test('Explicit display photos in capture review are idempotent and never inferred from recognition images',async(t)=>{
 reset();const key=randomUUID(),body={...input,matchMode:'new',photo:photo(jpeg)};
 const first=await request('/api/captures/save','POST',body,key);assert.equal(first.status,201);await image(first.body.photoUrl);
 const again=await request('/api/captures/save','POST',body,key);assert.equal(again.body._id,first.body._id);assert.equal(memory.snapshot().item_photos.length,1);
 assert.equal((await request('/api/captures/save','POST',{...body,photo:photo(alternate)},key)).status,409);
 const plain=await request('/api/captures/save','POST',{...input,name:'No auto photo',matchMode:'new',sourcePhoto:'unused recognition image'},randomUUID());assert.equal(plain.status,201);assert.equal(plain.body.photoUrl,null);
 t.mock.method(console,'error',()=>{});memory.failWrite('capture_receipts');const failed=await request('/api/captures/save','POST',{...body,name:'Rollback photo'},randomUUID());assert.equal(failed.status,503);assert.equal(memory.snapshot().item_photos.length,1);
});

test('Matched purchases adopt a planned photo only when the existing identity has no saved photo',async()=>{
 for(const existingPhoto of [false,true]){
  reset();const target=await create(existingPhoto?{photo:photo(jpeg)}:{});
  const result=await request('/api/shopping-items','POST',{...plan,name:target.name,photo:photo(alternate)});const item=result.body;
  await request('/api/shopping-items/'+item._id+'/picked-up','PATCH',{pickedUp:true});
  const transferred=await request('/api/shopping-items/transfer','POST',{items:[{shoppingItemId:item._id,quantity:1,unit:'bag',storageId:null,matchMode:'auto'}]});assert.equal(transferred.body.recorded,1);
  const stock=(await request('/api/ingredients')).body.ingredients[0];assert.equal(stock._id,target._id);await image(stock.photoUrl,existingPhoto?jpeg:alternate);assert.equal(memory.snapshot().item_photos.length,1);
 }
});

test('Photo edits work for zero-stock identities, and a photo-storage failure rolls back the purchase',async(t)=>{
 reset();const target=await create();await request('/api/ingredients/'+target._id+'/batches/'+target.batches[0]._id,'DELETE');
 const added=await request('/api/ingredients/'+target._id+'/photo','PATCH',{photo:photo(jpeg)});assert.equal(added.status,200);assert.equal(added.body.batches.length,0);await image(added.body.photoUrl);
 const planResult=await request('/api/shopping-items','POST',{...plan,photo:photo(alternate)});const item=planResult.body;await request('/api/shopping-items/'+item._id+'/picked-up','PATCH',{pickedUp:true});const rows={items:[{shoppingItemId:item._id,quantity:1,unit:'bag',storageId:null,matchMode:'auto'}]};
 t.mock.method(console,'error',()=>{});memory.failWrite('item_photos');const failed=await request('/api/shopping-items/transfer','POST',rows);assert.equal(failed.body.failed,1);assert.equal(memory.snapshot().ingredients.length,1);assert.equal(memory.snapshot().shopping_items[0].pickedUp,true);await image(item.photoUrl,alternate);
 assert.equal((await request('/api/shopping-items/transfer','POST',rows)).body.recorded,1);assert.equal(memory.snapshot().ingredients.length,2);
});
