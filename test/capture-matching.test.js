const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {ObjectId}=require('mongodb');
const serverless=require('serverless-http');
const database=require('../db');const {memoryDatabase}=require('./memory-db.cjs');const memory=memoryDatabase();
database.getDatabase=async()=>memory.db;database.withTransaction=work=>memory.transact(work);
const {createApp}=require('../app');
const {possibleMatches,aliasPolicy}=require('../capture-matching');
const {resolveMatch}=require('../matching');const {aliasChoiceAllowed}=require('../public/capture-drafts');
const {legacyLocations}=require('../storage');
const handle=serverless(createApp());
async function request(path,body,key){const r=await handle({httpMethod:'POST',path,headers:{'content-type':'application/json',...(key?{'idempotency-key':key}:{})},body:JSON.stringify(body),isBase64Encoded:false},{});return {status:r.statusCode,body:JSON.parse(r.body)};}
function seed(){
 const categoryId=new ObjectId();
 const coconut={_id:new ObjectId(),name:'My Organic Coconut Water',categoryId,extra:'keep',stockVersion:1,batches:[{_id:new ObjectId(),quantity:1,unit:'L',packageSize:'1 L carton',storageId:legacyLocations.pantry._id,expiryDate:new Date('2026-12-20T00:00:00Z')}]};
 const shiitake={_id:new ObjectId(),name:'Shiitake mushrooms',categoryId:null,batches:[{_id:new ObjectId(),quantity:200,unit:'g',storageId:legacyLocations.fridge._id,expiryDate:null}]};
 const oyster={...shiitake,_id:new ObjectId(),name:'Oyster mushrooms'};
 memory.reset({ingredients:[coconut,shiitake,oyster],ingredient_aliases:[],categories:[{_id:categoryId,name:'Drinks',nameKey:'drinks'}],storage_locations:Object.values(legacyLocations).map(l=>({...l,nameKey:l.name.toLowerCase(),revision:0}))});
 return {coconut,shiitake,oyster};
}
const purchase=(name,extra={})=>({name,quantity:2,unit:'bottles',packageSize:'500 mL',storageId:String(legacyLocations.fridge._id),categoryId:null,expiryDate:'2026-12-26',matchMode:'new',...extra});

test('Shopping capture creates an unpicked planned purchase with an explicit inventory link, without changing stock',async()=>{
 const {coconut}=seed();const before=memory.snapshot().ingredients;const key=randomUUID();
 const body=purchase('coconut water',{destination:'shopping',matchMode:'selected',matchId:String(coconut._id),rememberAlias:true});
 const first=await request('/api/captures/save',body,key);assert.equal(first.status,201);
 assert.equal(first.body.plannedQuantity,2);assert.equal(first.body.pickedUp,false);assert.equal(first.body.ingredientId,String(coconut._id));assert.equal(first.body.categoryId,String(coconut.categoryId));
 assert.equal(first.body.packageSize,'500 mL');assert.equal(first.body.quantity,undefined);
 assert.deepEqual(memory.snapshot().ingredients,before);
 const again=await request('/api/captures/save',body,key);assert.equal(again.body._id,first.body._id);assert.equal(memory.snapshot().shopping_items.length,1);
 assert.equal(memory.snapshot().ingredient_aliases[0].suggestOnly,true);
 const duplicate=await request('/api/captures/save',body,randomUUID());assert.equal(duplicate.status,409);assert.match(duplicate.body.error,/already on Shopping List/);
 assert.equal(memory.snapshot().shopping_items.length,1);assert.deepEqual(memory.snapshot().ingredients,before);
 const otherDestination=await request('/api/captures/save',{...body,destination:'kitchen'},key);assert.equal(otherDestination.status,409);assert.deepEqual(memory.snapshot().ingredients,before);
});

test('A new Shopping capture remains planned until the existing picked-up and transfer flow confirms it',async()=>{
 seed();const before=memory.snapshot().ingredients;
 const result=await request('/api/captures/save',purchase('Dragonfruit',{destination:'shopping'}),randomUUID());assert.equal(result.status,201);
 assert.equal(result.body.status,'pending');assert.equal(result.body.ingredientId,undefined);assert.deepEqual(memory.snapshot().ingredients,before);
 const item=memory.snapshot().shopping_items[0];await memory.db.collection('shopping_items').updateOne({_id:item._id},{$set:{pickedUp:true}});
 const transfer=await request('/api/shopping-items/transfer',{items:[{shoppingItemId:result.body._id,quantity:2,unit:'bottles',storageId:null,matchMode:'auto'}]});
 assert.equal(transfer.body.recorded,1);assert.equal(memory.snapshot().ingredients.length,before.length+1);assert.equal(memory.snapshot().shopping_items.length,0);
});

test('Shopping receipt and alias failures roll back planned items; invalid destination cannot write',async(t)=>{
 t.mock.method(console,'error',()=>{});
 for(const collection of ['shopping_items','capture_receipts','ingredient_aliases']){
  const {coconut}=seed();const before=memory.snapshot().ingredients;const key=randomUUID();const body=purchase('coconut water',{destination:'shopping',matchMode:'selected',matchId:String(coconut._id),rememberAlias:true});
  memory.failWrite(collection);assert.equal((await request('/api/captures/save',body,key)).status,503);assert.equal((memory.snapshot().shopping_items||[]).length,0);assert.deepEqual(memory.snapshot().ingredients,before);
  assert.equal((await request('/api/captures/save',body,key)).status,201);assert.equal(memory.snapshot().shopping_items.length,1);
 }
 assert.equal((await request('/api/captures/save',purchase('X',{destination:'somewhere'}),randomUUID())).status,400);
});

test('Coconut qualifier differences and all mushroom varieties are suggestions only; checking is read-only',async()=>{
 const {coconut,shiitake,oyster}=seed();const before=memory.snapshot();
 const response=await request('/api/captures/matches',{names:['coconut water','organic coconut water','mushrooms','dragonfruit']});assert.equal(response.status,200);
 assert.deepEqual(response.body.matches[0].candidateIds,[String(coconut._id)]);assert.deepEqual(response.body.matches[1].candidateIds,[String(coconut._id)]);
 assert.deepEqual(new Set(response.body.matches[2].candidateIds),new Set([String(shiitake._id),String(oyster._id)]));assert.deepEqual(response.body.matches[3].candidateIds,[]);
 assert.ok(response.body.inventory[0].totals.length);assert.equal(response.body.inventory[0].categoryName,'Drinks');assert.equal(response.body.matches[2].aliasPolicy.blocked,true);
 assert.deepEqual(memory.snapshot(),before);
 const plain={_id:new ObjectId(),name:'coconut water'};const candidates=possibleMatches('coconut water',[coconut,plain]);assert.equal(candidates.length,2);assert.ok(candidates.some(food=>food._id===plain._id));
});
test('No guessed/automatic merging: new mode rejects possible matches; Keep as new intentionally creates only another identity',async()=>{
 const {coconut}=seed();const before=memory.snapshot().ingredients;
 const unresolved=await request('/api/captures/save',purchase('coconut water'),randomUUID());assert.equal(unresolved.status,409);assert.equal(unresolved.body.code,'CAPTURE_MATCH_REVIEW_REQUIRED');assert.deepEqual(memory.snapshot().ingredients,before);
 assert.equal((await request('/api/captures/save',purchase('coconut water',{matchMode:'auto'}),randomUUID())).status,400);
 const kept=await request('/api/captures/save',purchase('coconut water',{matchMode:'separate'}),randomUUID());assert.equal(kept.status,201);assert.notEqual(kept.body._id,String(coconut._id));assert.equal(memory.snapshot().ingredients.length,4);assert.deepEqual(memory.snapshot().ingredients[0],before[0]);
 const fresh=await request('/api/captures/save',purchase('Dragonfruit'),randomUUID());assert.equal(fresh.status,201);assert.equal(fresh.body.name,'Dragonfruit');
});
test('Selected capture preserves the user name/category/old batch and appends independent quantities, units, locations and dates',async()=>{
 const {coconut}=seed();const original=memory.snapshot().ingredients[0];
 const body=purchase('coconut water',{matchMode:'selected',matchId:String(coconut._id),rememberAlias:true});const key=randomUUID();
 const responses=await Promise.all([1,2,3].map(()=>request('/api/captures/save',body,key)));assert.ok(responses.every(r=>r.status===201));
 const saved=memory.snapshot().ingredients[0];assert.equal(saved.name,coconut.name);assert.equal(String(saved.categoryId),String(coconut.categoryId));assert.equal(saved.extra,'keep');assert.equal(saved.batches.length,2);assert.deepEqual(saved.batches[0],original.batches[0]);
 assert.equal(saved.batches[1].quantity,2);assert.equal(saved.batches[1].unit,'bottles');assert.equal(String(saved.batches[1].storageId),String(legacyLocations.fridge._id));assert.equal(saved.batches[1].expiryDate.toISOString().slice(0,10),'2026-12-26');assert.equal(saved.batches[1].sourceCaptureId,key);
 assert.deepEqual(new Set(responses[0].body.totals.map(total=>total.unit)),new Set(['L','bottles']));assert.equal(memory.snapshot().ingredients.length,3);assert.equal(memory.snapshot().capture_receipts.length,1);
 assert.equal(memory.snapshot().ingredient_aliases[0].suggestOnly,true);
 const alias=resolveMatch({name:'coconut water'},memory.snapshot().ingredients,memory.snapshot().ingredient_aliases);assert.equal(alias.kind,'ambiguous');
 assert.equal((await request('/api/captures/save',{...body,quantity:3},key)).status,409);assert.equal(memory.snapshot().ingredients[0].batches.length,2);
 const next=await request('/api/captures/save',purchase('organic coconut water',{matchMode:'selected',matchId:String(coconut._id),quantity:3,unit:'L',packageSize:'1 L carton',expiryDate:'2027-01-02'}),randomUUID());
 assert.equal(next.status,201);assert.equal(next.body.batches.length,3);assert.deepEqual(memory.snapshot().ingredients[0].batches[0],original.batches[0]);assert.equal(next.body.totals.find(total=>total.unit==='L').quantity,4);assert.equal(new Set(next.body.batches.map(b=>b.expiryDate?.slice(0,10))).size,3);
});
test('Generic mushrooms cannot become aliases for a type, but either type can receive an explicitly selected new batch',async()=>{
 const {shiitake,oyster}=seed();const body=purchase('mushrooms',{matchMode:'selected',matchId:String(shiitake._id),rememberAlias:true});
 assert.equal((await request('/api/captures/save',body,randomUUID())).status,409);assert.equal(memory.snapshot().ingredient_aliases?.length||0,0);assert.equal(memory.snapshot().ingredients[1].batches.length,1);
 const chosen=await request('/api/captures/save',{...body,rememberAlias:false,matchId:String(oyster._id),unit:'packs'},randomUUID());assert.equal(chosen.status,201);assert.equal(chosen.body.name,'Oyster mushrooms');assert.equal(chosen.body.batches.length,2);assert.equal(memory.snapshot().ingredients[1].batches.length,1);
 const review=await request('/api/captures/matches',{names:['mushrooms']});assert.equal(review.body.matches[0].candidateIds.length,2);
});
test('Alias conflicts and real inventory names cannot be silently reassigned; alternatives only suggest their confirmed target',async()=>{
 const {coconut,shiitake}=seed();
 memory.reset({...memory.snapshot(),ingredient_aliases:[{_id:'my favorite drink',ingredientId:shiitake._id,suggestOnly:true}]});
 assert.equal(aliasChoiceAllowed(aliasPolicy('my favorite drink',memory.snapshot().ingredients,memory.snapshot().ingredient_aliases),coconut._id),false);
 const conflict=await request('/api/captures/save',purchase('my favorite drink',{matchMode:'selected',matchId:String(coconut._id),rememberAlias:true}),randomUUID());assert.equal(conflict.status,409);assert.equal(String(memory.snapshot().ingredient_aliases[0].ingredientId),String(shiitake._id));
 assert.equal(aliasChoiceAllowed(aliasPolicy('Shiitake mushrooms',memory.snapshot().ingredients,[]),coconut._id),false);
});
test('Stale/deleted targets, raced new items, invalid input and receipt/alias failures never add unintended stock',async()=>{
 const {coconut}=seed();const baseline=memory.snapshot().ingredients;
 assert.equal((await request('/api/captures/save',purchase('A new item',{matchMode:'selected',matchId:String(new ObjectId())}),randomUUID())).status,409);assert.deepEqual(memory.snapshot().ingredients,baseline);
 for(const body of [purchase('x',{quantity:0}),purchase('x',{unit:''}),purchase('x',{matchMode:'selected',matchId:'bad'})])assert.equal((await request('/api/captures/save',body,randomUUID())).status,400);
 assert.equal((await request('/api/captures/save',purchase('x'))).status,400);
 for(const collection of ['capture_receipts','ingredient_aliases']){
  const body=purchase('coconut water',{matchMode:'selected',matchId:String(coconut._id),rememberAlias:true});const key=randomUUID();memory.failWrite(collection);
  assert.equal((await request('/api/captures/save',body,key)).status,503);assert.deepEqual(memory.snapshot().ingredients,baseline);assert.equal(memory.snapshot().capture_receipts?.length||0,0);assert.equal(memory.snapshot().ingredient_aliases?.length||0,0);
 }
 // A no-match review can become stale before confirmation: the save rechecks it.
 const name='Organic coconut water';assert.equal((await request('/api/captures/save',purchase(name),randomUUID())).status,409);assert.deepEqual(memory.snapshot().ingredients,baseline);
});
test('A receipt survives later target removal and prevents a repeated capture from recreating or appending stock',async()=>{
 const {coconut}=seed();const key=randomUUID(),body=purchase('coconut water',{matchMode:'selected',matchId:String(coconut._id)});
 assert.equal((await request('/api/captures/save',body,key)).status,201);await memory.db.collection('ingredients').deleteOne({_id:coconut._id});
 assert.equal((await request('/api/captures/save',body,key)).status,201);assert.equal(memory.snapshot().ingredients.length,2);assert.equal(memory.snapshot().capture_receipts.length,1);
});
