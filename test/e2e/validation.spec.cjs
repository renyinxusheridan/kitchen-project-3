const {test,expect}=require('@playwright/test');
const bwip=require('bwip-js');
let image;
test.beforeAll(async()=>{image=await bwip.toBuffer({bcid:'code128',text:'GROCERIES',scale:2,height:10,padding:10,backgroundcolor:'FFFFFF'});});
async function load(page){await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');}
async function open(page,method){await page.locator('#floating-add').click();await page.getByRole('button',{name:method,exact:true}).click();}
async function upload(page){await page.locator('#capture-upload-photo').setInputFiles({name:'groceries.png',mimeType:'image/png',buffer:image});await expect(page.getByRole('button',{name:'Identify items',exact:true})).toBeVisible();}
const drafts=[{name:'Known oat milk',quantity:'',unit:'',category:'',storage:'',expiryDate:''},{name:'',quantity:2,unit:'bags'},{name:'Complete preserved food',quantity:4,unit:'packs'}];

test('Recognition immediately identifies each missing required field, clears corrections and blocks incomplete saves',async({page,request},info)=>{
 await page.route('**/api/captures/extract',route=>route.fulfill({json:{items:drafts}}));let saves=0;
 await page.route('**/api/captures/save',route=>{saves++;return route.fulfill({status:400,json:{error:'Fixture: keep reviewing.'}});});
 await load(page);await open(page,'Add from photo');await upload(page);await page.getByRole('button',{name:'Identify items',exact:true}).click();
 const rows=page.locator('.capture-row');await expect(rows).toHaveCount(3);await expect(page.locator('#capture-required-summary')).toContainText('Complete the highlighted fields');
 await expect(rows.nth(0).locator('.draft-issues')).toHaveText('2 required details missing');await expect(rows.nth(1).locator('.draft-issues')).toHaveText('1 required detail missing');await expect(rows.nth(2).locator('[aria-invalid="true"]')).toHaveCount(0);
 for(const [row,key,text] of [[0,'Quantity','Enter a quantity.'],[0,'Unit','Unit is required.'],[1,'Item name','Item name is required.']]){
  const input=rows.nth(row).getByLabel(key,{exact:true});await expect(input).toHaveAttribute('aria-invalid','true');
  const errorId=(await input.getAttribute('aria-describedby')).split(' ').at(-1);await expect(page.locator('#'+errorId)).toHaveText(text);await expect(input.locator('..').locator('.required-label')).toHaveText('Required');
  expect(await input.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(254, 243, 242)');
 }
 for(const label of ['Storage location (optional)','Expiry date (optional)','Category (optional)'])await expect(rows.first().getByLabel(label,{exact:true})).not.toHaveAttribute('aria-invalid');
 const before=(await (await request.get('/__snapshot')).json()).ingredients;
 await page.locator('#capture-save').click();await expect(rows.first().getByLabel('Quantity',{exact:true})).toBeFocused();expect(saves).toBe(0);expect((await (await request.get('/__snapshot')).json()).ingredients).toEqual(before);
 await rows.first().getByLabel('Quantity',{exact:true}).fill('1.5');await expect(rows.first().getByLabel('Quantity',{exact:true})).not.toHaveAttribute('aria-invalid');await expect(rows.first().getByLabel('Unit',{exact:true})).toHaveAttribute('aria-invalid','true');
 await rows.first().getByLabel('Unit',{exact:true}).fill('cartons');await rows.nth(1).getByLabel('Item name',{exact:true}).fill('Corrected grocery');await expect(page.locator('#capture-required-summary')).not.toBeVisible();await expect(page.locator('#capture-review [aria-invalid="true"]')).toHaveCount(0);
 await expect(rows.first().getByLabel('Item name',{exact:true})).toHaveValue('Known oat milk');await expect(rows.nth(2).getByLabel('Quantity',{exact:true})).toHaveValue('4');
 for(const row of await rows.all()){await expect(row.locator('.capture-match')).not.toContainText('Checking existing');const choice=row.getByRole('button',{name:'Keep as new item',exact:true});if(await choice.isVisible())await choice.click();}
 await page.locator('#capture-save').click();await expect.poll(()=>saves).toBe(3);await expect(rows.first().getByLabel('Quantity',{exact:true})).toHaveValue('1.5');
 await page.screenshot({path:info.outputPath('multiple-draft-validation.png')});
});

test('Manual validates on interaction or submit, keeps optional blanks neutral and resets when reopened',async({page})=>{
 await load(page);await open(page,'Add manually');const dialog=page.locator('#ingredient-dialog');await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
 await page.locator('#quantity').focus();await expect(page.locator('#name')).toHaveAttribute('aria-invalid','true');await expect(page.locator('#name-error')).toHaveText('Item name is required.');
 await page.locator('#quantity').fill('0');await expect(page.locator('#quantity-error')).toHaveText('Enter a quantity greater than zero.');await page.locator('#save-button').click();await expect(page.locator('#name')).toBeFocused();
 await page.locator('#name').fill('Manual preserved food');await page.locator('#quantity').fill('2');await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
 await page.locator('#unit').selectOption('__custom__');await page.locator('#save-button').click();await expect(page.locator('#unit-custom')).toBeFocused();await expect(page.locator('#unit-custom-error')).toHaveText('Unit is required.');await page.locator('#unit-custom').fill('crates');await expect(page.locator('#unit-custom')).not.toHaveAttribute('aria-invalid');
 for(const id of ['storage','expiryDate','category'])await expect(page.locator('#'+id)).not.toHaveAttribute('aria-invalid');
 page.once('dialog',dialog=>dialog.accept());await page.keyboard.press('Escape');await open(page,'Add manually');await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);await expect(page.locator('#name')).toHaveValue('');
});

test('Manual method switching preserves work and destination without adding stock',async({page,request})=>{
 await load(page);
 for(const destination of ['kitchen','shopping']){
  await page.locator('#'+destination+'-tab').click();await open(page,'Add manually');
  const prefix=destination==='kitchen'?'':'shopping-',form=destination==='kitchen'?'ingredient-form':'shopping-form';
  await page.locator('#'+prefix+'name').fill('Carried manual draft');await page.locator('#'+prefix+'quantity').fill('3');
  const before=(await (await request.get('/__snapshot')).json()).ingredients;
  await page.locator('#'+form+'-method').selectOption('barcode');await expect(page.locator('#capture-dialog')).toBeVisible();await expect(page.locator('.capture-row').getByLabel('Item name',{exact:true})).toHaveValue('Carried manual draft');await expect(page.locator('.capture-row').getByLabel(destination==='kitchen'?'Quantity':'Planned quantity',{exact:true})).toHaveValue('3');await expect(page.locator('#capture-destination')).toContainText(destination==='kitchen'?'My Kitchen':'Shopping List');
  await expect(page.getByRole('button',{name:'Start camera',exact:true})).toBeVisible();expect((await (await request.get('/__snapshot')).json()).ingredients).toEqual(before);
  page.once('dialog',dialog=>dialog.accept());await page.keyboard.press('Escape');
 }
});

test('Capture states choose one primary action and only expose retry when relevant',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{throw new DOMException('Denied','NotAllowedError');}},configurable:true}));
 await load(page);await open(page,'Scan barcode');await expect(page.locator('#capture-retry')).not.toBeVisible();await expect(page.getByRole('button',{name:'Start camera',exact:true})).toHaveClass(/primary/);await expect(page.getByRole('button',{name:'Look up barcode',exact:true})).toHaveClass(/secondary/);
 await page.getByLabel('Barcode number',{exact:true}).focus();await expect(page.getByRole('button',{name:'Look up barcode',exact:true})).toHaveClass(/primary/);await expect(page.getByRole('button',{name:'Start camera',exact:true})).toHaveClass(/secondary/);
 await page.getByRole('button',{name:'Start camera',exact:true}).click();await expect(page.locator('#capture-message')).toContainText('permission was denied');await expect(page.locator('#capture-retry')).toBeVisible();await page.keyboard.press('Escape');
 await open(page,'Add from photo');await expect(page.locator('#capture-retry')).not.toBeVisible();await expect(page.locator('#capture-save')).not.toBeVisible();await upload(page);await expect(page.locator('#capture-retry')).toBeVisible();
 let release;const gate=new Promise(resolve=>release=resolve);await page.route('**/api/captures/extract',async route=>{await gate;await route.fulfill({json:{items:[{name:'Ready food',quantity:2,unit:'bags'}]}});});
 await page.getByRole('button',{name:'Identify items',exact:true}).click();await expect(page.locator('#capture-dialog')).toHaveAttribute('data-phase','processing');await expect(page.getByRole('button',{name:'Identify items',exact:true})).toBeDisabled();await expect(page.locator('#capture-retry')).not.toBeVisible();await expect(page.locator('#capture-save')).not.toBeVisible();release();
 await expect(page.locator('#capture-dialog')).toHaveAttribute('data-phase','review');await expect(page.locator('#capture-save')).toBeVisible();await expect(page.getByRole('button',{name:'Identify items',exact:true})).not.toBeVisible();await expect(page.locator('#capture-cancel')).toHaveClass(/quiet/);
});

test('Entry sections and fixed footers remain usable on phones, with the keyboard, and desktop',async({page},info)=>{
 await load(page);
 for(const size of [{width:320,height:568},{width:402,height:874},{width:1280,height:800}]){
  await page.setViewportSize(size);
  for(const [method,id] of [['Scan barcode','capture-dialog'],['Add from photo','capture-dialog'],['Add by voice','capture-dialog'],['Add manually','ingredient-dialog']]){
   await open(page,method);const dialog=page.locator('#'+id);await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
   const metrics=await dialog.evaluate(el=>{const c=el.querySelector('.sheet-content').getBoundingClientRect(),f=el.querySelector('.entry-footer').getBoundingClientRect();return{overflow:el.scrollWidth-el.clientWidth,contentBottom:c.bottom,footerTop:f.top,footerBottom:f.bottom};});expect(metrics.overflow).toBeLessThanOrEqual(1);expect(metrics.contentBottom).toBeLessThanOrEqual(metrics.footerTop+1);expect(metrics.footerBottom).toBeLessThanOrEqual(size.height+1);
   if(size.width===402)await page.screenshot({path:info.outputPath(method.replaceAll(' ','-')+'.png')});await page.keyboard.press('Escape');
  }
 }
 await page.setViewportSize({width:402,height:874});await open(page,'Add manually');await page.evaluate(()=>{const viewport=new EventTarget();Object.assign(viewport,{height:380,offsetTop:0});Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});window.dispatchEvent(new Event('resize'));});
 await page.locator('#save-button').click();await expect(page.locator('#name')).toBeFocused();const input=await page.locator('#name').boundingBox(),footer=await page.locator('#ingredient-dialog .entry-footer').boundingBox();expect(input.y).toBeGreaterThan(0);expect(input.y+input.height).toBeLessThanOrEqual(footer.y);expect(footer.y+footer.height).toBeLessThanOrEqual(381);
});
