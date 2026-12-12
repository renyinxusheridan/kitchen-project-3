const assert=require('node:assert/strict');
const {test}=require('node:test');
const {requiredError}=require('../public/form-validation');

test('Manual and recognition required-field rules distinguish missing, invalid and complete details',()=>{
 for(const value of ['',null,undefined,'   ']){
  assert.equal(requiredError('name',value),'Item name is required.');
  assert.equal(requiredError('quantity',value),'Enter a quantity.');
  assert.equal(requiredError('unit',value),'Unit is required.');
 }
 for(const value of ['0','-2','Infinity','NaN','tomorrow'])assert.equal(requiredError('quantity',value),'Enter a quantity greater than zero.');
 for(const value of ['1','0.25','1e2'])assert.equal(requiredError('quantity',value),'');
 assert.equal(requiredError('name','  Cherry tomatoes  '),'');assert.ok(requiredError('name','a'.repeat(101)));
 assert.equal(requiredError('unit','bags'),'');assert.ok(requiredError('unit','a'.repeat(41)));
});
