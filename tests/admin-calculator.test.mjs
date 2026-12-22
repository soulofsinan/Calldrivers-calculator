import test from 'node:test';
import assert from 'node:assert/strict';
import {localCalculation} from '../admin/calculator.js';
test('admin calculator shares driver formula and rounds combined remainder once',()=>{
 assert.equal(localCalculation('730 + 300').result,12090);
 assert.equal(localCalculation('50.04,50.04').result,1);
 assert.equal(localCalculation('50\n50.00').result,0);
 assert.equal(localCalculation('').result,undefined);
});
test('rejects invalid, below floor, excessive precision and too many entries',()=>{
 for(const value of ['49.99','50.123','NaN','5000 - 50','   +  ','1000000001',Array(21).fill('50').join(',')])assert.ok(localCalculation(value).error,value);
});
