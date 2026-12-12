const {test,expect}=require('@playwright/test');
const bwip=require('bwip-js');
const snapshot=async request=>(await request.get('/__snapshot')).json();
async function load(page){await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');}
async function open(page,method){await page.locator('#floating-add').click();await page.getByRole('button',{name:method,exact:true}).click();}
async function photo(page,items){
 await page.route('**/api/captures/extract',route=>route.fulfill({json:{items}}));
 await page.locator('#capture-upload-photo').setInputFiles({name:'food.png',mimeType:'image/png',buffer:await bwip.toBuffer({bcid:'code128',text:'GROCERIES',scale:2,height:10,padding:10,backgroundcolor:'FFFFFF'})});
 await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-review')).toBeVisible();
}
async function keepNew(page){const match=page.locator('.capture-match').last();await expect(match).not.toContainText('Checking existing');const choice=match.getByRole('button',{name:'Keep as new item',exact:true});if(await choice.isVisible())await choice.click();}

test('One Add control exposes equal actions in both views, rotates, handles keyboard/outside dismissal and never asks for permissions',async({page})=>{
 await page.addInitScript(()=>{globalThis.mediaRequests=0;navigator.mediaDevices.getUserMedia=async()=>{mediaRequests++;throw Error('Unexpected permission');};});
 await load(page);
 for(const view of ['kitchen','shopping']){
  await page.locator('#'+view+'-tab').click();
  await expect(page.locator('#floating-add')).toHaveAttribute('aria-label',view==='shopping'?'Add to Shopping List':'Add to My Kitchen');
  await page.locator('#floating-add').focus();await page.keyboard.press('Enter');
  await expect(page.locator('#floating-add')).toHaveAttribute('aria-expanded','true');
  await expect(page.getByRole('button',{name:'Add manually',exact:true})).toBeFocused();
  for(const label of ['Add manually','Scan barcode','Add from photo','Add by voice']){
   const action=page.getByRole('button',{name:label,exact:true});await expect(action).toBeVisible();const box=await action.boundingBox();expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press('End');await expect(page.getByRole('button',{name:'Add by voice',exact:true})).toBeFocused();await page.keyboard.press('ArrowUp');await expect(page.getByRole('button',{name:'Add from photo',exact:true})).toBeFocused();
  await expect.poll(()=>page.locator('#floating-add span').evaluate(el=>getComputedStyle(el).transform)).toContain('0.707');
  await page.keyboard.press('Escape');await expect(page.locator('#floating-add')).toBeFocused();await expect(page.locator('#floating-add')).toHaveAttribute('aria-expanded','false');
  await page.locator('#floating-add').click();await page.locator('#add-menu-backdrop').click({position:{x:4,y:4}});await expect(page.locator('#floating-add')).toHaveAttribute('aria-expanded','false');
  await page.locator('#floating-add').click();await page.evaluate(()=>document.querySelector('#settings-button').click());await expect(page.locator('#settings-dialog')).toBeVisible();await expect(page.locator('#floating-add')).toHaveAttribute('aria-expanded','false');await expect(page.locator('#settings-dialog [data-close]')).toBeEnabled();await page.keyboard.press('Escape');await expect(page.locator('#settings-dialog')).not.toBeVisible();
 }
 expect(await page.evaluate(()=>mediaRequests)).toBe(0);
 await page.locator('#floating-add').click();await page.evaluate(()=>document.querySelector('#kitchen-tab').click());await expect(page.locator('#floating-add')).toHaveAttribute('aria-expanded','false');
 await page.locator('#compare-button').click();await expect(page.locator('#floating-add')).not.toBeVisible();
});

test('All four methods open in their originating view and return focus to Add',async({page})=>{
 await load(page);
 for(const view of ['kitchen','shopping']){
  await page.locator('#'+view+'-tab').click();
  await open(page,'Add manually');await expect(page.locator(view==='kitchen'?'#ingredient-dialog':'#shopping-dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('#floating-add')).toBeFocused();
  for(const method of ['Scan barcode','Add from photo','Add by voice']){
   await open(page,method);await expect(page.locator('#capture-destination')).toContainText(view==='shopping'?'Shopping List':'My Kitchen');await expect(page.locator('#capture-save')).toHaveText('Confirm and save to '+(view==='shopping'?'Shopping List':'My Kitchen'));
   await page.keyboard.press('Escape');await expect(page.locator('#floating-add')).toBeFocused();
  }
 }
});

test('Photo drafts plan purchases, retain matches and edits when switching methods, and transfer only after checkmark confirmation',async({page,request})=>{
 await load(page);await page.locator('#shopping-tab').click();const before=await snapshot(request);
 await open(page,'Add from photo');await photo(page,[{name:'Spinach',quantity:2,unit:'bags'}]);
 const row=page.locator('.capture-row');await expect(row.locator('.capture-match')).toContainText('Is this an existing item?');await row.getByRole('button',{name:'Use existing item',exact:true}).click();await row.getByLabel('Planned quantity',{exact:true}).fill('3');
 await page.locator('#capture-switch').selectOption('voice');await expect(row.getByLabel('Planned quantity',{exact:true})).toHaveValue('3');await expect(row.locator('.capture-match')).toContainText('Planning a purchase for “Spinach”');await expect(page.getByRole('button',{name:'Start recording',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Enter manually',exact:true}).click();await expect(row.getByLabel('Planned quantity',{exact:true})).toHaveValue('3');await expect(page.locator('#capture-heading')).toHaveText('Add manually');
 await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();
 const planned=await snapshot(request);expect(planned.ingredients).toEqual(before.ingredients);const item=planned.shopping_items.find(item=>item.name==='Spinach');expect(item.pickedUp).toBe(false);expect(item.plannedQuantity).toBe(3);
 await page.locator('#picked-'+item._id).check();await expect(page.locator('#transfer-picked')).toBeEnabled();expect((await snapshot(request)).ingredients).toEqual(before.ingredients);
 await page.locator('#transfer-picked').click();await page.locator('#bulk-save').click();await expect(page.locator('#bulk-dialog')).not.toBeVisible();
 const after=await snapshot(request);const food=after.ingredients.find(food=>food.name==='Spinach');expect(food.batches).toHaveLength(before.ingredients.find(food=>food.name==='Spinach').batches.length+1);expect(after.shopping_items.some(row=>row._id===item._id)).toBe(false);
});

test('Shopping barcode and voice results save planned quantities without stock writes',async({page,request,browserName})=>{
 if(browserName!=='webkit')await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{const context=new AudioContext();const oscillator=context.createOscillator();const target=context.createMediaStreamDestination();oscillator.connect(target);oscillator.start();return target.stream;};});
 // The frozen macOS WebKit build cannot grant native microphone permission.
 // Exercise its recorder callbacks with a media adapter; Chromium uses its real
 // MediaRecorder above with an oscillator stream. Extraction is mocked in both.
 if(browserName==='webkit')await page.addInitScript(()=>{
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})},configurable:true});
  globalThis.MediaRecorder=class {
   static isTypeSupported(type){return type==='audio/mp4';}
   constructor(){this.state='inactive';}
   start(){this.state='recording';}
   stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['synthetic voice fixture'],{type:'audio/mp4'})});this.onstop?.();}
  };
 });
 await load(page);await page.locator('#shopping-tab').click();const before=(await snapshot(request)).ingredients;
 await page.route('**/api/captures/barcode/*',route=>route.fulfill({json:{product:{name:'Menu barcode plan',packageSize:'500 g'}}}));
 await open(page,'Scan barcode');await page.getByLabel('Or enter the barcode number').fill('3017620422003');await page.getByRole('button',{name:'Look up barcode'}).click();await expect(page.locator('.capture-row')).toBeVisible();await page.locator('#capture-review').getByLabel('Planned quantity',{exact:true}).fill('2');await page.locator('#capture-review').getByLabel('Unit',{exact:true}).fill('packs');await keepNew(page);await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();
 await page.route('**/api/captures/extract',route=>route.fulfill({json:{items:[{name:'Menu voice plan',quantity:1,unit:'bag'}]}}));
 await open(page,'Add by voice');await page.getByRole('button',{name:'Start recording',exact:true}).click();await expect(page.getByRole('button',{name:'Stop recording',exact:true})).toBeVisible();await page.waitForTimeout(600);await page.getByRole('button',{name:'Stop recording',exact:true}).click();await page.getByRole('button',{name:'Propose items from recording'}).click();await expect(page.locator('.capture-row')).toBeVisible();await keepNew(page);await page.locator('#capture-save').click();await expect(page.locator('#capture-dialog')).not.toBeVisible();
 const after=await snapshot(request);expect(after.ingredients).toEqual(before);for(const name of ['Menu barcode plan','Menu voice plan'])expect(after.shopping_items.find(item=>item.name===name).pickedUp).toBe(false);
});

test('Edited drafts ask before closing or replacing; switch and append keep existing work and matches',async({page})=>{
 await load(page);await open(page,'Add from photo');await photo(page,[{name:'Draft preserved fruit',quantity:2,unit:'bags'}]);await keepNew(page);await page.locator('#capture-review').getByLabel('Quantity',{exact:true}).fill('7');
 page.once('dialog',dialog=>dialog.dismiss());await page.keyboard.press('Escape');await expect(page.locator('#capture-dialog')).toBeVisible();await expect(page.locator('#capture-review').getByLabel('Quantity',{exact:true})).toHaveValue('7');
 page.once('dialog',dialog=>dialog.dismiss());await page.locator('#capture-retry').click();await expect(page.locator('#capture-review').getByLabel('Quantity',{exact:true})).toHaveValue('7');
 await page.locator('#capture-switch').selectOption('barcode');await expect(page.locator('#capture-review').getByLabel('Quantity',{exact:true})).toHaveValue('7');
 await page.route('**/api/captures/barcode/*',route=>route.fulfill({json:{product:{name:'Second reviewed food',packageSize:'100 g'}}}));await page.getByLabel('Or enter the barcode number').fill('3017620422003');await page.getByRole('button',{name:'Look up barcode'}).click();await expect(page.locator('.capture-row')).toHaveCount(2);await expect(page.locator('.capture-row').first().getByLabel('Quantity',{exact:true})).toHaveValue('7');
 page.once('dialog',dialog=>dialog.accept());await page.keyboard.press('Escape');await expect(page.locator('#capture-dialog')).not.toBeVisible();
});

test('No barcode and missing database record have distinct explanations and recovery',async({page})=>{
 await load(page);await open(page,'Scan barcode');await page.getByRole('button',{name:'No barcode available',exact:true}).click();await expect(page.locator('#capture-message')).toContainText('Loose produce');
 await page.route('**/api/captures/barcode/*',route=>route.fulfill({status:404,json:{code:'PRODUCT_NOT_FOUND',error:'Not found'}}));await page.getByLabel('Or enter the barcode number').fill('2891536521');await page.getByRole('button',{name:'Look up barcode'}).click();await expect(page.locator('#capture-message')).toContainText('The barcode was read, but the database has no matching record');await expect(page.locator('#capture-switch')).toBeEnabled();await page.getByRole('button',{name:'Enter manually',exact:true}).click();await expect(page.locator('#capture-review')).toBeVisible();
});

test('iPhone list space, final checkmarks, dynamic keyboard layout, desktop and reduced motion',async({page},info)=>{
 for(const viewport of [{width:320,height:568},{width:402,height:874},{width:1280,height:800}]){
  await page.setViewportSize(viewport);await load(page);await page.locator('#kitchen-tab').click();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('#ingredient-list').evaluate(el=>el.clientHeight)).toBeGreaterThan(viewport.height-240);
  await page.locator('#shopping-tab').click();await expect(page.locator('#shopping-list')).toHaveAttribute('aria-busy','false');await expect(page.locator('#shopping-cards>li').last()).toBeVisible();await page.locator('#shopping-list').evaluate(el=>el.scrollTop=el.scrollHeight);
  const final=await page.locator('#shopping-cards>li').last().boundingBox(),fab=await page.locator('#floating-add').boundingBox();expect(final.y+final.height).toBeLessThan(fab.y);
  await page.locator('#floating-add').click();await expect(page.getByRole('button',{name:'Add manually',exact:true})).toBeInViewport();await expect(page.getByRole('button',{name:'Add by voice',exact:true})).toBeInViewport();await page.waitForTimeout(260);await page.screenshot({path:info.outputPath('add-menu-'+viewport.width+'.png')});await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:402,height:874});await open(page,'Add manually');await page.evaluate(()=>{const viewport=new EventTarget();Object.assign(viewport,{height:380,offsetTop:0});Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});window.dispatchEvent(new Event('resize'));});
 const sheet=await page.locator('#shopping-dialog').boundingBox();expect(sheet.y).toBeGreaterThanOrEqual(0);expect(sheet.y+sheet.height).toBeLessThanOrEqual(381);
 await page.locator('#shopping-name').focus();await page.locator('#shopping-save').scrollIntoViewIfNeeded();const save=await page.locator('#shopping-save').boundingBox();expect(save.y+save.height).toBeLessThanOrEqual(381);await page.keyboard.press('Escape');
 await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#floating-add').click();expect(await page.locator('.add-method').first().evaluate(el=>getComputedStyle(el).transitionDuration)).toBe('0s');expect(await page.locator('#floating-add span').evaluate(el=>getComputedStyle(el).transitionDuration)).toBe('0s');
});
