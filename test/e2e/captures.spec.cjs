const { test, expect } = require('@playwright/test');
const bwip = require('bwip-js');
const fixture=async(qr=false)=>bwip.toBuffer({bcid:qr?'qrcode':'ean13',text:qr?'https://example.com':'3017620422003',scale:3,height:24,includetext:false,padding:20,backgroundcolor:'FFFFFF'});
const photoDraft={name:'Oat milk',quantity:'',unit:'',packageSize:'1 L',expiryDate:'',storage:'',uncertainFields:['quantity','unit'],sourceText:'Oat milk 1 L'};
async function load(page){await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');}
async function upload(page){await page.getByRole('button',{name:'Add from photo',exact:true}).click();await page.locator('#capture-upload-photo').setInputFiles({name:'groceries.png',mimeType:'image/png',buffer:await fixture()});await expect(page.getByRole('button',{name:'Propose items from photo'})).toBeVisible();}
async function mockExtraction(page,items=[photoDraft]){await page.route('**/api/captures/extract',route=>route.fulfill({json:{items}}));}
async function drafts(page){await upload(page);await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-review')).toBeVisible();}
async function fillRequired(page,name='My custom oat milk'){const row=page.locator('.capture-row').first();await row.getByLabel('Item name',{exact:true}).fill(name);await row.getByLabel('Quantity',{exact:true}).fill('1.5');await row.getByLabel('Unit (custom wording allowed)').fill('my cartons');return row;}
const snapshot=async request=>(await request.get('/__snapshot')).json();

test('Mobile and desktop preserve list space, Compare, accessible labels and no horizontal overflow',async({page})=>{
 for(const viewport of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1280,height:800}]){
  await page.setViewportSize(viewport);await load(page);
  await expect(page.getByRole('button',{name:'Scan barcode',exact:true})).toBeVisible();
  expect(await page.locator('#ingredient-list').evaluate(el=>el.clientHeight)).toBeGreaterThan(85);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('layout-'+viewport.width+'.png')});
  await page.getByRole('button',{name:'Compare',exact:true}).click();
  // The inherited 60px top inset leaves 84px stock windows on the shortest phone.
  for(const id of ['#ingredient-list','#shopping-list'])expect(await page.locator(id).evaluate(el=>el.clientHeight)).toBeGreaterThan(75);
  await page.getByRole('button',{name:'Exit Compare'}).click();
  await page.getByRole('button',{name:'Add by voice',exact:true}).click();
  expect(await page.locator('#capture-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
});
test('Photo remains visible; corrections and optional blanks save only on confirmation, double clicks create once',async({page,request})=>{
 await load(page);await mockExtraction(page);const before=(await snapshot(request)).ingredients.length;
 await drafts(page);await expect(page.locator('#capture-source img')).toBeVisible();
 const row=await fillRequired(page,'Testing custom oat milk');
 await page.screenshot({path:test.info().outputPath('photo-review.png')});
 await expect(row.getByLabel('Expiry date (optional)')).toHaveValue('');await expect(row.getByLabel('Storage location (optional)')).toHaveValue('');
 expect((await snapshot(request)).ingredients.length).toBe(before);
 // Dispatch repeated submits in the same event turn; the save lock must win.
 await page.locator('#capture-review').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
 await expect(page.locator('#capture-dialog')).not.toBeVisible();
 const saved=(await snapshot(request)).ingredients.filter(i=>i.name==='Testing custom oat milk');expect(saved).toHaveLength(1);expect(saved[0].batches[0].unit).toBe('my cartons');expect(saved[0].batches[0].expiryDate).toBeNull();
});
test('Photo cancellation, removed drafts and manual fallback never write inventory',async({page,request})=>{
 await load(page);await mockExtraction(page);const before=(await snapshot(request)).ingredients.length;
 await drafts(page);await page.getByRole('button',{name:'Remove item',exact:true}).click();await expect(page.locator('#capture-save')).toBeDisabled();await page.keyboard.press('Escape');
 expect((await snapshot(request)).ingredients.length).toBe(before);
 await upload(page);await page.getByRole('button',{name:'Use manual entry'}).click();await expect(page.locator('#ingredient-dialog')).toBeVisible();await page.keyboard.press('Escape');
 expect((await snapshot(request)).ingredients.length).toBe(before);
});
test('Missing required values prevent saving, all review fields remain editable, 400 preserves corrections',async({page,request})=>{
 await load(page);await mockExtraction(page);await drafts(page);
 const before=(await snapshot(request)).ingredients.length;
 await page.locator('#capture-save').click();expect((await snapshot(request)).ingredients.length).toBe(before);
 const row=await fillRequired(page);await row.getByLabel('Expiry date (optional)').fill('2027-02-28');
 await row.getByLabel('Category (optional)').selectOption({label:'Grains'});await row.getByLabel('Storage location (optional)').selectOption({label:'Pantry'});
 await page.route('**/api/ingredients',async route=>route.request().method()==='POST'?route.fulfill({status:400,json:{error:'Please review the item.'}}):route.continue());
 await page.locator('#capture-save').click();await expect(row.locator('.form-message')).toContainText('Please review');
 await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('1.5');await expect(row.getByLabel('Item name',{exact:true})).toBeEnabled();
 await page.keyboard.press('Escape');
});
test('Lost save response retries the frozen payload and same key without adding inventory twice',async({page,request})=>{
 await load(page);await mockExtraction(page);await drafts(page);await fillRequired(page,'Lost response fixture');
 let first=true;const keys=[];
 await page.route('**/api/ingredients',async route=>{
  if(route.request().method()!=='POST')return route.continue();keys.push(route.request().headers()['idempotency-key']);
  if(first){first=false;await route.fetch();return route.abort('failed');}return route.continue();
 });
 await page.locator('#capture-save').click();await expect(page.locator('.capture-row .form-message')).toContainText('uncertain');
 await expect(page.locator('.capture-row').getByLabel('Quantity',{exact:true})).toBeDisabled();
 await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();
 expect(keys).toHaveLength(2);expect(keys[1]).toBe(keys[0]);expect((await snapshot(request)).ingredients.filter(i=>i.name==='Lost response fixture')).toHaveLength(1);
});
test('Quota failure permits retry of same photo and manual entry; cancel ignores a delayed response',async({page})=>{
 await load(page);let calls=0;
 await page.route('**/api/captures/extract',route=>{calls++;return calls===1?route.fulfill({status:429,json:{error:'Gemini quota is currently exhausted. Wait and retry, or use manual entry.'}}):route.fulfill({json:{items:[photoDraft]}});});
 await upload(page);await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-message')).toContainText('quota');
 await expect(page.locator('#capture-source img')).toBeVisible();await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-review')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.unroute('**/api/captures/extract');let release;const gate=new Promise(resolve=>release=resolve);
 await page.route('**/api/captures/extract',async route=>{await gate;await route.fulfill({json:{items:[photoDraft]}}).catch(()=>{});});
 await upload(page);await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-message')).toContainText('Asking');await page.getByRole('button',{name:'Cancel',exact:true}).click();release();await expect(page.locator('#capture-dialog')).not.toBeVisible();
});
test('Microphone recording uses multiple editable drafts and retains package wording',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{const context=new AudioContext();const oscillator=context.createOscillator();const destination=context.createMediaStreamDestination();oscillator.connect(destination);oscillator.start();return destination.stream;};});
 await load(page);await mockExtraction(page,[{name:'mandarins',quantity:1,unit:'bag',packageSize:'containing 8 mandarins',sourceText:'1 bag containing 8 mandarins',storage:'Pantry',expiryDate:'2027-01-02'},{name:'Oat milk',quantity:2,unit:'cartons',sourceText:'2 cartons of oat milk'}]);
 await page.getByRole('button',{name:'Add by voice',exact:true}).click();await page.getByRole('button',{name:'Start recording',exact:true}).click();
 await expect(page.getByRole('button',{name:'Stop recording',exact:true})).toBeVisible();
 await page.waitForTimeout(700);await page.getByRole('button',{name:'Stop recording',exact:true}).click();await expect(page.locator('#capture-source audio')).toBeVisible();
 await page.getByRole('button',{name:'Propose items from recording'}).click();await expect(page.locator('.capture-row')).toHaveCount(2);
 const row=page.locator('.capture-row').first();await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('1');await expect(row.getByLabel('Unit (custom wording allowed)')).toHaveValue('bag');await expect(row.getByLabel('Package contents / size (optional)')).toHaveValue('containing 8 mandarins');await expect(row.getByLabel('Expiry date (optional)')).toHaveValue('2027-01-02');await expect(row.getByLabel('Storage location (optional)')).toHaveValue('6b0600000000000000000003');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
});
test('Camera and microphone permission denial have retry and manual recovery',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError');};});await load(page);
 for(const [method,start] of [['Scan barcode','Start camera'],['Add by voice','Start recording']]){
  await page.getByRole('button',{name:method,exact:true}).click();await page.getByRole('button',{name:start,exact:true}).click();await expect(page.locator('#capture-message')).toContainText('permission was denied');await expect(page.getByRole('button',{name:'Use manual entry'})).toBeEnabled();await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
});
async function fakeCamera(page,qr=false){
 const data=(await fixture(qr)).toString('base64');
 await page.addInitScript(({data})=>{navigator.mediaDevices.getUserMedia=async()=>{
  const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;canvas.getContext('2d').drawImage(image,0,0);const stream=canvas.captureStream(5);globalThis.fixtureStream=stream;return stream;
 };},{data});
}
test('Actual WASM decoder scans camera fixture into OFF draft, stops camera, never auto-saves',async({page,request})=>{
 await fakeCamera(page);await page.route('**/api/captures/barcode/*',route=>route.fulfill({json:{code:'3017620422003',product:{name:'Fixture food',brands:'Fixture brand',packageSize:'400 g'}}}));await load(page);
 const before=(await snapshot(request)).ingredients.length;await page.getByRole('button',{name:'Scan barcode',exact:true}).click();await page.getByRole('button',{name:'Start camera',exact:true}).click();await expect(page.locator('#capture-review')).toBeVisible();
 await expect(page.locator('#capture-source')).toContainText('Fixture brand');await expect(page.locator('.capture-row').getByLabel('Quantity',{exact:true})).toHaveValue('');expect((await snapshot(request)).ingredients.length).toBe(before);expect(await page.evaluate(()=>fixtureStream.active)).toBe(false);await page.getByRole('button',{name:'Cancel',exact:true}).click();
});
test('Actual QR decoding is rejected and cancellation releases camera tracks',async({page})=>{
 await fakeCamera(page,true);await load(page);await page.getByRole('button',{name:'Scan barcode',exact:true}).click();await page.getByRole('button',{name:'Start camera',exact:true}).click();await expect(page.locator('#capture-message')).toContainText('QR codes are unsupported');expect(await page.evaluate(()=>fixtureStream.active)).toBe(false);await expect(page.locator('#capture-review')).not.toBeVisible();await page.keyboard.press('Escape');
});
test('Product not found offers retry and manual fallback',async({page})=>{
 await load(page);await page.route('**/api/captures/barcode/*',route=>route.fulfill({status:404,json:{error:'This product was not found. Retry another barcode or use manual entry.'}}));await page.getByRole('button',{name:'Scan barcode',exact:true}).click();await page.getByLabel('Or enter the barcode number').fill('3017620422003');await page.getByRole('button',{name:'Look up barcode'}).click();await expect(page.locator('#capture-message')).toContainText('not found');await page.getByRole('button',{name:'Use manual entry'}).click();await expect(page.locator('#ingredient-dialog')).toBeVisible();
});
test('Existing manual CRUD, shopping list, Compare category sync, and Settings still work',async({page})=>{
 await load(page);await page.locator('#add-ingredient').click();await page.locator('#name').fill('Manual baseline fixture');await page.locator('#quantity').fill('2');await page.locator('#save-button').click();await expect(page.locator('#ingredient-dialog')).not.toBeVisible();await expect(page.getByRole('heading',{name:'Manual baseline fixture',exact:true})).toBeVisible();
 const card=page.locator('.ingredient-card').filter({has:page.getByRole('heading',{name:'Manual baseline fixture',exact:true})});await card.getByRole('button',{name:'More actions for Manual baseline fixture'}).click();await card.getByRole('button',{name:'Edit Manual baseline fixture',exact:true}).click();await page.locator('#quantity').fill('3');await page.locator('#save-button').click();await expect(page.locator('#ingredient-dialog')).not.toBeVisible();await expect(card.locator('.amount')).toContainText('3');
 await page.locator('#shopping-tab').click();await page.locator('#add-shopping').click();await page.locator('#shopping-name').fill('Shopping baseline fixture');await page.locator('#shopping-quantity').fill('2');await page.locator('#shopping-save').click();await expect(page.locator('#shopping-dialog')).not.toBeVisible();await expect(page.getByRole('heading',{name:'Shopping baseline fixture',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Compare',exact:true}).click();await page.locator('#category-filter').selectOption({label:'Grains'});await expect(page.locator('#shopping-category-filter')).toHaveValue(await page.locator('#category-filter').inputValue());await page.getByRole('button',{name:'Exit Compare'}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();for(const heading of ['Units','Categories','Storage locations'])await expect(page.getByRole('heading',{name:heading,exact:true})).toBeAttached();await page.keyboard.press('Escape');
});

test('Unreadable barcode times out with retry and releases the camera',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;canvas.getContext('2d').fillRect(0,0,640,480);globalThis.fixtureStream=canvas.captureStream(5);return fixtureStream;};});
 await load(page);await page.clock.install();await page.getByRole('button',{name:'Scan barcode',exact:true}).click();await page.getByRole('button',{name:'Start camera',exact:true}).click();await expect(page.locator('#capture-message')).toContainText('Scanning');await page.clock.fastForward(21000);await expect(page.locator('#capture-message')).toContainText('No readable barcode');expect(await page.evaluate(()=>fixtureStream.active)).toBe(false);await expect(page.getByRole('button',{name:'Retry capture'})).toBeEnabled();
});
test('Cancelling during pending camera or microphone permission stops late streams',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{globalThis.releaseDevice=()=>{const canvas=document.createElement('canvas');canvas.width=100;canvas.height=100;globalThis.fixtureStream=canvas.captureStream(1);resolve(fixtureStream);};});});
 await load(page);
 for(const [method,start] of [['Scan barcode','Start camera'],['Add by voice','Start recording']]){
  await page.getByRole('button',{name:method,exact:true}).click();await page.getByRole('button',{name:start,exact:true}).click();await expect(page.locator('#capture-message')).toContainText('Waiting');await page.keyboard.press('Escape');await page.evaluate(()=>releaseDevice());await expect.poll(()=>page.evaluate(()=>fixtureStream.active)).toBe(false);await expect(page.locator('#capture-dialog')).not.toBeVisible();
 }
});
