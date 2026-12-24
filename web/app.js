import {defaults,parseSettings,validSettings,calculate,money,displayValue} from './calculation.js?v=3.3.14';
const id=s=>document.getElementById(s);
const key='cd-offline-formula-v1';
let settings={...defaults};
try {const saved=JSON.parse(localStorage.getItem(key));if(validSettings(saved))settings=saved;} catch {}
const input=id('adminCalcAmounts'),output=document.querySelector('output'),error=id('adminCalcError');
const details=id('adminCalcDetails'),fields=[...details.querySelectorAll('[data-calc]')];
const deduction=id('deduction'),percentage=id('percentage');
function render(){
 const calc=calculate(input.value,settings);
 error.textContent=calc.error;
 input.setAttribute('aria-invalid',String(!!calc.error));
 output.textContent=calc.result===undefined?'—':money(calc.result);
 details.hidden=calc.result===undefined;
 for(const field of fields)field.textContent=calc[field.dataset.calc]===undefined?'':money(calc[field.dataset.calc]);
}
function updateTerms(){
 const d=displayValue(settings.deduction),r=displayValue(settings.rate);
 deduction.value=d;percentage.value=r;
 id('currentTerms').textContent='−₹'+d+' · '+r+'%';
 document.querySelector('.formula').textContent='Subtract ₹'+d+' from each amount, then take '+r+'% of the remainder.';
 const badge=id('onlineBadge');if(badge.className!=='ready')badge.textContent=r+'% rate';
 render();
}
function setTerms(next){
 settings=next;id('settingsError').textContent='';
 try {
  localStorage.setItem(key,JSON.stringify(settings));
  id('settingsStatus').textContent='Formula preferences saved on this device.';
 } catch {id('settingsStatus').textContent='Formula updated for this session.';}
 updateTerms();
}
id('formulaSettings').addEventListener('submit',e=>{
 e.preventDefault();
 const next=parseSettings(deduction.value,percentage.value);
 if(!next){id('settingsError').textContent='Enter a valid deduction and a percentage from 0 to 100, with up to two decimal places.';return;}
 setTerms(next);
});
id('resetFormula').onclick=()=>setTerms({...defaults});
id('amountForm').addEventListener('submit',e=>{e.preventDefault();render();});
input.addEventListener('input',render);
id('adminCalcClear').onclick=()=>{input.value='';render();input.focus();};
updateTerms();
const status = document.getElementById('offlineStatus');
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(async reg => {
    const worker = reg.installing || reg.waiting || reg.active;
    if (!worker) throw new Error('No offline worker');
    if (worker.state !== 'activated') await new Promise((resolve,reject)=>{
      const check=()=>{if(worker.state==='activated')resolve();else if(worker.state==='redundant')reject(new Error('Offline setup failed'));};
      worker.addEventListener('statechange',check);check();
    });
    const badge=document.getElementById('onlineBadge');
    badge.textContent='Ready offline';
    badge.className='ready';
    status.textContent='Ready offline. No login. Amounts are never saved or sent.';
  }).catch(() => { status.textContent='No login. Amounts are never saved or sent. Offline setup unavailable; connect to reload.'; });
} else status.textContent='No login. Amounts are never saved or sent. Offline installation not supported by this browser.';

const appearance=document.getElementById('appearance');
function displayMode(mode) {
  document.documentElement.dataset.theme=mode;
  appearance.setAttribute('aria-checked',String(mode==='dark'));
  document.querySelector('meta[name="theme-color"]').content=mode==='dark'?'#000000':'#f2f2f7';
}
displayMode(document.documentElement.dataset.theme);
appearance.onclick=()=>{
  const mode=document.documentElement.dataset.theme==='dark'?'light':'dark';
  displayMode(mode);
  try {localStorage.setItem('cd-offline-appearance',mode);} catch {}
};
