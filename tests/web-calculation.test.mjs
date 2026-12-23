import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,defaults,parseSettings,validSettings,displayValue} from '../web/calculation.js';
import {localCalculation} from '../admin/calculator.js';
test('web defaults deduct fifty per entry, apply 30%; admin remains thirteen',()=>{
 assert.deepEqual(calculate('730 + 300'),{gross:103000,deduction:10000,net:93000,result:27900,error:''});
 assert.equal(calculate('750').result,21000);
 assert.equal(calculate('50').result,0);
 assert.equal(localCalculation('730 + 300').result,12090);
});
test('adjustable deduction and percent validate exactly; round only once',()=>{
 const settings=parseSettings('25.50','12.75');
 assert.deepEqual(settings,{deduction:2550,rate:1275});
 assert.equal(calculate('100 + 200',settings).result,3175);
 assert.equal(calculate('50.01 + 50.01',defaults).result,1);
 assert.equal(calculate('999999999.99',parseSettings('0','99.99')).result,99989999999);
 assert.equal(calculate('40',settings).result,185);
 assert.equal(calculate('0',parseSettings('0','100')).result,0);
 for(const [a,b] of [['','30'],['-1','30'],['50','100.01'],['50','3.333'],['50.001','30'],['1e2','30']])assert.equal(parseSettings(a,b),null);
 assert.equal(validSettings({deduction:5000,rate:10001}),false);
 for(const value of ['25.49','abc','50.001',' + ',Array(21).fill('50').join('+')])assert.ok(calculate(value,settings).error);
 assert.equal(displayValue(5000),'50');assert.equal(displayValue(1275),'12.75');assert.equal(displayValue(0),'0');
});
