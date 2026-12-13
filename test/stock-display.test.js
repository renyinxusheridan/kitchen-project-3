const assert=require('node:assert/strict');const {test}=require('node:test');
const display=require('../public/stock-display'),expiry=require('../public/expiry');
const batch=(quantity,unit,extra={})=>({quantity,unit,...extra});

test('Stock summaries normalize known unit case/plurals without mutating stored batches or converting different units',()=>{
 const item={batches:[batch(1,'box'),batch(1,'Bag')]},before=structuredClone(item);
 assert.equal(display.amounts(item),'1 box + 1 bag');assert.deepEqual(item,before);
 assert.equal(display.amounts({batches:[batch(1,'Box'),batch(2,'boxes')]}),'3 boxes');
 assert.equal(display.amounts({batches:[batch(.1,'bag'),batch(.2,'bags')]}),'0.3 bags');
 assert.equal(display.amounts({batches:[batch(500,'g'),batch(1,'kg')]}),'500 g + 1 kg');
 assert.equal(display.amounts({batches:[batch(1,'bag',{packageSize:'500 g'}),batch(2,'bags',{packageSize:'1 kg'})]}),'1 bag (500 g) + 2 bags (1 kg)');
 assert.equal(display.amounts({batches:[batch(1,'T'),batch(1,'t')]}),'1 T + 1 t');
 assert.equal(display.amounts({batches:[]}),'No stock');
});

test('Expiry summaries describe affected active batches instead of labeling all stock expired',()=>{
 const now=new Date(2026,11,12,12);const item={batches:[batch(1,'box',{expiryDate:'2026-12-10'}),batch(1,'bag',{expiryDate:'2026-12-25'})]};
 assert.deepEqual(display.expirySummary(item,now,expiry),[{tone:'expired',text:'1 batch expired'}]);
 item.batches.push(batch(2,'boxes',{expiryDate:'2026-12-13'}));assert.deepEqual(display.expirySummary(item,now,expiry),[{tone:'expired',text:'1 batch expired'},{tone:'soon',text:'1 batch expires soon'}]);
 item.batches.push(batch(0,'bags',{expiryDate:'2026-12-01'}));assert.equal(display.expirySummary(item,now,expiry)[0].text,'1 batch expired');
});
