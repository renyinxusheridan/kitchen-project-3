// Existing cancellation journeys explicitly accept discarding edited drafts.
const {test,expect}=require('@playwright/test');
const bwip=require('bwip-js');
test('iPhone review date stays within its card, primary fields stay visible and source wording is collapsed',async({page},testInfo)=>{
 const fixture=await bwip.toBuffer({bcid:'code128',text:'GROCERY TEST',scale:2,height:15,padding:10,backgroundcolor:'FFFFFF'});
 await page.route('**/api/captures/extract',route=>route.fulfill({json:{items:[{name:'Apples',quantity:1,unit:'bag',contentsCount:12,storage:'Fridge',expiryDate:'2026-12-26',sourceText:'A bag of apples that has a total of twelve in it. This is raw captured wording.',uncertainFields:[]}]}}));
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');await page.locator('#floating-add').click();await page.getByRole('button',{name:'Add from photo',exact:true}).click();await page.locator('#capture-upload-photo').setInputFiles({name:'groceries.png',mimeType:'image/png',buffer:fixture});await page.getByRole('button',{name:'Propose items from photo'}).click();await expect(page.locator('#capture-review')).toBeVisible();
  const row=page.locator('.capture-row'),date=row.getByLabel('Expiry date (optional)');
  await expect(row.locator('.capture-match')).not.toContainText('Checking existing');await row.getByRole('button',{name:'Keep as new item',exact:true}).click();
  await expect(date).toHaveValue('2026-12-26');await expect(row.getByLabel('Contents count (optional)')).toHaveValue('12');await expect(row.locator('.capture-wording')).not.toBeVisible();await expect(row.locator('.capture-more')).not.toHaveAttribute('open','');
  for(const dateValue of ['2026-12-26','','2027-01-01']){
   await date.fill(dateValue);
   const metrics=await date.evaluate(input=>{const r=input.getBoundingClientRect(),p=input.parentElement.getBoundingClientRect(),card=input.closest('.capture-row');return {right:r.right,parentRight:p.right,left:r.left,parentLeft:p.left,overflow:card.scrollWidth-card.clientWidth,documentOverflow:document.documentElement.scrollWidth-innerWidth};});
   expect(metrics.right).toBeLessThanOrEqual(metrics.parentRight+1);expect(metrics.left).toBeGreaterThanOrEqual(metrics.parentLeft-1);expect(metrics.overflow).toBeLessThanOrEqual(1);expect(metrics.documentOverflow).toBeLessThanOrEqual(1);
  }
  expect(await row.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(650);
  await page.screenshot({path:testInfo.outputPath('review-'+testInfo.project.name+'-'+width+'.png')});
  await row.getByText('Captured wording',{exact:true}).click();await expect(row.locator('.capture-wording')).toBeVisible();await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
});

test('Existing-item matching stays compact on iPhone widths and keeps editable purchase fields',async({page,request},testInfo)=>{
 const created=await request.post('/api/ingredients',{data:{name:'Organic coconut water',quantity:1,unit:'L',storageId:null,categoryId:null,expiryDate:'2026-12-20'}});expect(created.ok()).toBe(true);const food=await created.json();
 const fixture=await bwip.toBuffer({bcid:'code128',text:'COCONUT',scale:2,height:12,padding:10,backgroundcolor:'FFFFFF'});
 await page.route('**/api/captures/extract',route=>route.fulfill({json:{items:[{name:'coconut water',quantity:2,unit:'bottles',packageSize:'500 mL',expiryDate:'2027-01-02'}]}}));
 try{
  for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});await page.goto('/');await expect(page.locator('#ingredient-count')).not.toHaveText('—');await page.locator('#floating-add').click();await page.getByRole('button',{name:'Add from photo',exact:true}).click();await page.locator('#capture-upload-photo').setInputFiles({name:'coconut.png',mimeType:'image/png',buffer:fixture});await page.getByRole('button',{name:'Propose items from photo'}).click();const row=page.locator('.capture-row'),match=row.locator('.capture-match');await expect(match).toContainText('Is this an existing item?');
   await page.screenshot({path:testInfo.outputPath('matching-pending-'+testInfo.project.name+'-'+width+'.png')});
   await match.getByRole('button',{name:'Use existing item',exact:true}).click();await expect(match).toContainText('Adding a batch to “Organic coconut water”');await expect(row.getByLabel('Quantity',{exact:true})).toHaveValue('2');await expect(row.getByLabel('Expiry date (optional)')).toHaveValue('2027-01-02');
   await expect(row.getByLabel('Quantity',{exact:true})).toBeEnabled();await expect(row.getByLabel('Unit',{exact:true})).toBeEnabled();
   const overflow=await row.evaluate(el=>({card:el.scrollWidth-el.clientWidth,match:el.querySelector('.capture-match').scrollWidth-el.querySelector('.capture-match').clientWidth,page:document.documentElement.scrollWidth-innerWidth}));expect(overflow.card).toBeLessThanOrEqual(1);expect(overflow.match).toBeLessThanOrEqual(1);expect(overflow.page).toBeLessThanOrEqual(1);
   await page.screenshot({path:testInfo.outputPath('matching-selected-'+testInfo.project.name+'-'+width+'.png')});await page.getByRole('button',{name:'Cancel',exact:true}).click();
  }
 }finally{await request.delete('/api/ingredients/'+food._id);}
});

test.beforeEach(async({page})=>{page.on('dialog',dialog=>dialog.accept());});
