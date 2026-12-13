const {ObjectId}=require('mongodb');
const {parsePhoto,writePhoto,shoppingPhoto}=require('./item-photos');
const {createHash}=require('node:crypto');
const {getDatabase,withTransaction}=require('./db');
const {normalizeName,conservativeName,resolveMatch,rememberAlias}=require('./matching');
const {populateInventory,purchasedBatch,appendStockBatch}=require('./stock');
const {validateIngredient}=require('./ingredient-validation');
const {touchStorage,validId}=require('./storage');
const {touchCategory,categoryIdOf,fail}=require('./categories');
const {aliasChoiceAllowed}=require('./public/capture-drafts');

// These broad food/category names are useful suggestions, never aliases for one
// specific variety. All capture aliases also require confirmation on later use.
const genericNames=new Set('mushroom mushrooms vegetable vegetables fruit fruits food produce meat fish seafood milk water bread rice cheese apple apples chicken beef pork nuts beans berries'.split(' '));
const tokens=name=>new Set((normalizeName(name).match(/[\p{L}\p{N}]+/gu)||[]).map(conservativeName));
function aliasPolicy(name,inventory,aliases) {
  const normalized=normalizeName(name);
  const alias=aliases.find(alias=>alias._id===normalized && inventory.some(food=>String(food._id)===String(alias.ingredientId)));
  return {blocked:!normalized || genericNames.has(normalized),exactNameIds:inventory.filter(food=>normalizeName(food.name)===normalized).map(food=>String(food._id)),aliasTargetId:alias?String(alias.ingredientId):null};
}
function possibleMatches(name,inventory,aliases=[]) {
  if(!normalizeName(name))return [];
  const match=resolveMatch({name},inventory,aliases);
  const strong=match.ingredient?[match.ingredient]:match.candidates||[];
  const words=tokens(name);
  const similar=inventory.filter(food=>{
    const other=tokens(food.name);if(!words.size || !other.size)return false;
    const common=[...words].filter(word=>other.has(word)).length;
    // Containment handles dropped qualifiers, including organic and varieties.
    // Shared head words with another common term allow detailed alternatives.
    return common===Math.min(words.size,other.size) || (common>=2 && conservativeName(name).split(' ').at(-1)===conservativeName(food.name).split(' ').at(-1));
  });
  return [...new Map([...strong,...similar].map(food=>[String(food._id),food])).values()];
}
function summary(food) {
  return {_id:String(food._id),name:food.name,photoUrl:food.photoUrl||null,categoryName:food.categoryName||'Uncategorized',storageName:food.storageName||'Unassigned',expiryDate:food.expiryDate||null,
    totals:food.totals||[],batchCount:food.batches?.length||0};
}
async function reviewCaptureMatches(names) {
  if(!Array.isArray(names) || !names.length || names.length>30 || names.some(name=>typeof name!=='string' || name.length>100))throw fail(400,'Check between 1 and 30 draft names, at most 100 characters each.');
  const database=await getDatabase();
  const inventory=await populateInventory(await database.collection('ingredients').find({}).toArray());
  const aliases=await database.collection('ingredient_aliases').find({}).toArray();
  return {inventory:inventory.map(summary),matches:names.map(name=>({name,candidateIds:possibleMatches(name,inventory,aliases).map(food=>String(food._id)),aliasPolicy:aliasPolicy(name,inventory,aliases)}))};
}
function validateCapture(body,key) {
  if(body?.destination!==undefined && !['kitchen','shopping'].includes(body.destination))throw fail(400,'Choose My Kitchen or Shopping List.');
  if(typeof key!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw fail(400,'Use the original draft save key.');
  if(!['new','selected','separate'].includes(body?.matchMode))throw fail(400,'Choose Use existing item or Keep as new item.');
  if(body.matchMode==='selected' && !validId(body.matchId))throw fail(400,'Choose an existing inventory item.');
  if(body.rememberAlias!==undefined && typeof body.rememberAlias!=='boolean')throw fail(400,'Confirm whether to remember this alternative name.');
  if(body.rememberAlias && body.matchMode!=='selected')throw fail(400,'Alternative names need a confirmed existing item.');
  const req={body};let problem;
  validateIngredient(req,{status(status){this.code=status;return this;},json(data){problem=fail(this.code,data.error);}},()=>{});
  if(problem)throw problem;
  return {...req.ingredient,categoryId:req.ingredient.categoryId??null,storageId:req.ingredient.storageId??null};
}
async function saveCapturePurchase(body,key) {
  const purchase=validateCapture(body,key);
  const destination=body.destination || 'kitchen';
  const photo=Object.hasOwn(body,'photo')?parsePhoto(body.photo):undefined;
  const choice={matchMode:body.matchMode,matchId:body.matchMode==='selected'?String(new ObjectId(body.matchId)):null,rememberAlias:body.rememberAlias===true};
  // Keep existing kitchen receipts compatible. A shopping key cannot be reused
  // to add stock, including after an uncertain network response.
  const fingerprint=createHash('sha256').update(JSON.stringify({...purchase,...choice,...(photo!==undefined?{photo:photo?.version||null}:{}),...(destination==='shopping'?{destination}:{})})).digest('hex');
  return withTransaction(async(database,session)=>{
    await database.collection('_workflow_locks').updateOne({_id:'inventory-matching'},{$inc:{revision:1}},{session,upsert:true});
    const receipts=database.collection('capture_receipts');
    const previous=await receipts.findOne({_id:key},{session});
    if(previous){
      if(previous.fingerprint!==fingerprint)throw fail(409,'This draft was already saved with another choice. Check your lists before adding it again.');
      return previous.record;
    }
    const inventory=database.collection('ingredients');
    const all=await inventory.find({},{session}).toArray();
    const aliases=await database.collection('ingredient_aliases').find({},{session}).toArray();
    let target;
    if(choice.matchMode==='selected'){
      target=all.find(food=>String(food._id)===choice.matchId);
      if(!target)throw Object.assign(fail(409,'The selected item no longer exists. Review its match again.'),{code:'CAPTURE_MATCH_REVIEW_REQUIRED'});
      if(choice.rememberAlias && !aliasChoiceAllowed(aliasPolicy(purchase.name,all,aliases),target._id))throw fail(409,'This alternative name cannot be remembered safely. Uncheck that option and review again.');
    }else if(choice.matchMode==='new' && possibleMatches(purchase.name,all,aliases).length){
      throw Object.assign(fail(409,'A possible existing item is now available. Choose Use existing item or Keep as new item.'),{code:'CAPTURE_MATCH_REVIEW_REQUIRED'});
    }
    if(destination==='shopping'){
      const shopping=database.collection('shopping_items');
      if(target){
        const pending=await shopping.find({status:{$ne:'completed'}},{session}).toArray();
        if(pending.some(item=>String(item.ingredientId)===String(target._id) ||
          normalizeName(item.name)===normalizeName(target.name) ||
          String(resolveMatch(item,all,aliases).ingredient?._id)===String(target._id))){
          throw fail(409,'This item is already on Shopping List. Close the review and edit its planned quantity there.');
        }
      }
      const categoryId=target?categoryIdOf(target):purchase.categoryId;
      await touchCategory(database,session,categoryId);
      const record={_id:new ObjectId(),name:purchase.name,plannedQuantity:purchase.quantity,unit:purchase.unit,
        packageSize:purchase.packageSize || null,categoryId,pickedUp:false,status:'pending',
        ...(target?{ingredientId:target._id}:{})};
      if(photo!==undefined)Object.assign(record,await shoppingPhoto(database,session,record,photo));
      await shopping.insertOne(record,{session});
      if(choice.rememberAlias)await rememberAlias(database,session,purchase.name,target._id,{suggestOnly:true});
      await receipts.insertOne({_id:key,fingerprint,record,destination,shoppingItemId:record._id,createdAt:new Date(),source:'capture-review'},{session});
      return record;
    }
    await touchStorage(database,session,purchase.storageId);
    const batch={...purchasedBatch(purchase),sourceCaptureId:key};
    let record;
    if(target){
      record=await appendStockBatch(database,session,target,batch);
      if(choice.rememberAlias)await rememberAlias(database,session,purchase.name,target._id,{suggestOnly:true});
    }else{
      await touchCategory(database,session,purchase.categoryId);
      record={_id:new ObjectId(),name:purchase.name,categoryId:purchase.categoryId,batches:[batch],stockVersion:1};
      await inventory.insertOne(record,{session});
    }
    if(photo!==undefined){const photoVersion=await writePhoto(database,session,record._id,photo);record=await inventory.findOneAndUpdate({_id:record._id},{$set:{photoVersion}},{session,returnDocument:'after'});}
    await receipts.insertOne({_id:key,fingerprint,record,ingredientId:record._id,batchId:batch._id,createdAt:new Date(),source:'capture-review'},{session});
    return record;
  });
}
module.exports={possibleMatches,aliasPolicy,reviewCaptureMatches,saveCapturePurchase};
