// Existing cancellation journeys explicitly accept discarding edited drafts.
const {test,expect}=require('@playwright/test');const bwip=require('bwip-js');
let image;
test.beforeAll(async()=>{image=await bwip.toBuffer({bcid:'code128',text:'MATCH TEST',scale:2,height:12,padding:10,backgroundcolor:'FFFFFF'});});
async function stock(request,name,extra={}){const r=await request.post('/api/ingredients',{data:{name,quantity:1,unit:'L',categoryId:null,storageId:null,expiryDate:'2026-12-20',...extra}});expect(r.ok()).toBe(true);return r.json();}
async function extract(page,items){await page.route('**/api/captures/extract',route=>route.fulfill({json:{items}}));await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');await page.locator('#floating-add').click();await page.getByRole('button',{name:'Add from photo',exact:true}).click();await page.locator('#capture-upload-photo').setInputFiles({name:'groceries.png',mimeType:'image/png',buffer:image});await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-review')).toBeVisible();await expect(page.locator('.capture-match').first()).not.toContainText('Checking existing');}
const snapshot=async request=>(await request.get('/__snapshot')).json();
const rowDraft=(name,extra={})=>({name,quantity:2,unit:'bottles',packageSize:'500 mL',storage:'Fridge',expiryDate:'2026-12-26',...extra});

test('Coconut water requires explicit existing choice, preserves name and purchase values, and remembers only an opted-in suggestion',async({page,request})=>{
 const original=await stock(request,'Organic coconut water');
 try{
  await extract(page,[rowDraft('coconut water')]);const row=page.locator('.capture-row'),match=row.locator('.capture-match');
  await expect(match).toContainText('Is this an existing item?');await expect(match).toContainText('Organic coconut water');await expect(match).toContainText('1 L');
  const before=await snapshot(request);await page.locator('#capture-save').click();await expect(row.locator('.form-message')).toContainText('Choose Use existing item');expect((await snapshot(request)).ingredients.find(i=>i._id===original._id).batches.length).toBe(1);
  await match.getByRole('button',{name:'Use existing item',exact:true}).click();await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('2');await expect(row.getByLabel('Unit',{exact:true})).toHaveValue('bottles');await expect(row.getByLabel('Expiry date (optional)')).toHaveValue('2026-12-26');
  await row.getByLabel('Quantity',{exact:true}).fill('3');await row.getByLabel('Remember this alternative name as a suggestion').check();
  await page.locator('#capture-review').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await expect(page.locator('#capture-dialog')).not.toBeVisible();
  const after=await snapshot(request),saved=after.ingredients.find(i=>i._id===original._id);expect(after.ingredients.length).toBe(before.ingredients.length);expect(saved.name).toBe(original.name);expect(saved.batches).toHaveLength(2);expect(saved.batches[0].quantity).toBe(1);expect(saved.batches[0].unit).toBe('L');expect(saved.batches[1].quantity).toBe(3);expect(saved.batches[1].unit).toBe('bottles');expect(saved.batches[1].expiryDate.slice(0,10)).toBe('2026-12-26');expect(saved.batches[1].storageId).toBe('6b0600000000000000000001');expect(after.ingredient_aliases.find(a=>a._id==='coconut water').suggestOnly).toBe(true);
  await page.reload();await page.locator('#floating-add').click();await page.getByRole('button',{name:'Add from photo',exact:true}).click();await page.locator('#capture-upload-photo').setInputFiles({name:'again.png',mimeType:'image/png',buffer:image});await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('.capture-match')).toContainText('Is this an existing item?');await expect(page.locator('.capture-match')).not.toContainText('Adding a batch to');await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }finally{await request.delete('/api/ingredients/'+original._id);}
});
test('Multiple mushroom types require choosing a candidate and never offer a generic alias',async({page,request})=>{
 const shiitake=await stock(request,'Shiitake mushrooms',{quantity:200,unit:'g'}),oyster=await stock(request,'Oyster mushrooms',{quantity:1,unit:'packs'});
 try{
  await extract(page,[rowDraft('mushrooms',{quantity:1,unit:'bag',packageSize:null})]);const row=page.locator('.capture-row'),match=row.locator('.capture-match');
  const selector=match.getByLabel('Possible existing items');await expect(selector).toHaveValue('');await expect(match.getByRole('button',{name:'Use existing item',exact:true}).first()).toBeDisabled();
  await selector.selectOption(oyster._id);await expect(match).toContainText('1 packs');await match.getByRole('button',{name:'Use existing item',exact:true}).first().click();
  await expect(match).toContainText('Oyster mushrooms');await expect(row.getByLabel('Remember this alternative name as a suggestion')).toHaveCount(0);await expect(match).toContainText('Generic name');
  await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();const state=await snapshot(request);expect(state.ingredients.find(i=>i._id===oyster._id).batches).toHaveLength(2);expect(state.ingredients.find(i=>i._id===shiitake._id).batches).toHaveLength(1);expect(state.ingredient_aliases.some(a=>a._id==='mushrooms')).toBe(false);
 }finally{await request.delete('/api/ingredients/'+shiitake._id);await request.delete('/api/ingredients/'+oyster._id);}
});
test('Keep as new preserves an organic distinction, and a genuinely new food saves without an unnecessary match choice',async({page,request})=>{
 const original=await stock(request,'Organic coconut water');let created=[];
 try{
  await extract(page,[rowDraft('coconut water'),rowDraft('Purple dragonfruit')]);const rows=page.locator('.capture-row');await rows.first().getByRole('button',{name:'Keep as new item',exact:true}).click();await expect(rows.nth(1).locator('.capture-match')).toContainText('No existing match found');
  const before=(await snapshot(request)).ingredients;await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();const after=(await snapshot(request)).ingredients;created=after.filter(i=>!before.some(old=>old._id===i._id));expect(created).toHaveLength(2);expect(created.map(i=>i.name)).toEqual(expect.arrayContaining(['coconut water','Purple dragonfruit']));expect(after.find(i=>i._id===original._id).batches).toHaveLength(1);
 }finally{for(const item of created)await request.delete('/api/ingredients/'+item._id);await request.delete('/api/ingredients/'+original._id);}
});
test('Editing a draft name invalidates the old choice and retains other purchase edits',async({page,request})=>{
 const original=await stock(request,'Organic coconut water');
 try{
  await extract(page,[rowDraft('coconut water')]);const row=page.locator('.capture-row');await row.locator('.capture-match').getByRole('button',{name:'Use existing item',exact:true}).click();await row.getByLabel('Quantity',{exact:true}).fill('4.25');await row.getByLabel('Item name',{exact:true}).fill('Completely new lychee');
  await expect(row.locator('.capture-match')).toContainText('No existing match found');await expect(row.locator('.capture-match')).not.toContainText('Adding a batch to');await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('4.25');await expect(row.getByLabel('Unit',{exact:true})).toHaveValue('bottles');await page.keyboard.press('Escape');expect((await snapshot(request)).ingredients.find(i=>i._id===original._id).batches).toHaveLength(1);
 }finally{await request.delete('/api/ingredients/'+original._id);}
});
test('An inventory change after review prompts a new match decision while preserving the draft',async({page,request})=>{
 let original;
 try{
  await extract(page,[rowDraft('Rare tamarind beverage')]);const row=page.locator('.capture-row');await expect(row.locator('.capture-match')).toContainText('No existing match found');original=await stock(request,'Organic rare tamarind beverage');
  await page.locator('#capture-save').click();await expect(row.locator('.form-message')).toContainText('possible existing item');await expect(row.locator('.capture-match')).toContainText('Is this an existing item?');await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('2');expect((await snapshot(request)).ingredients.find(i=>i._id===original._id).batches).toHaveLength(1);await page.keyboard.press('Escape');
 }finally{if(original)await request.delete('/api/ingredients/'+original._id);}
});
test('A failed inventory check offers retry or explicit new-item confirmation without saving first',async({page,request})=>{
 await page.route('**/api/captures/matches',route=>route.fulfill({status:503,json:{error:'Inventory unavailable'}}));await extract(page,[rowDraft('Unknown new food')]);await expect(page.locator('.capture-match')).toContainText('Could not check inventory');const before=(await snapshot(request)).ingredients.length;await page.locator('#capture-save').click();expect((await snapshot(request)).ingredients.length).toBe(before);await page.getByRole('button',{name:'Keep as new item',exact:true}).click();await expect(page.locator('.capture-match')).toContainText('Keep as new item');await page.keyboard.press('Escape');
});

test.beforeEach(async({page})=>{page.on('dialog',dialog=>dialog.accept());});
