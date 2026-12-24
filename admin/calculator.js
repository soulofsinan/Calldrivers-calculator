import {money,total} from '../model.js?v=3.3.13';

export function localCalculation(text){
 const value=text.trim();
 const entries=value.split(/[+\s,]+/).filter(Boolean);
 if(!value)return {amounts:[],error:''};
 if(entries.length>20)return {amounts:[],error:'Enter up to 20 amounts.'};
 const amounts=entries.map(s=>/^\d+(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):NaN);
 if(!amounts.length||amounts.some(p=>!Number.isSafeInteger(p)||p<5000||p>100000000000))
   return {amounts:[],error:'Enter valid amounts of ₹50 or more, with up to two decimal places.'};
 const gross=amounts.reduce((sum,p)=>sum+p,0), deduction=amounts.length*5000;
 return {amounts,error:'',gross,deduction,net:gross-deduction,result:total(amounts)};
}

export function mountAdminCalculator(panel){
 const input=panel.querySelector('#adminCalcAmounts'), form=panel.querySelector('form'), output=panel.querySelector('output');
 const status=panel.querySelector('#adminCalcError'), details=panel.querySelector('#adminCalcDetails');
 const fields=Object.fromEntries([...panel.querySelectorAll('[data-calc]')].map(el=>[el.dataset.calc,el]));
 function render(){
  const calc=localCalculation(input.value);
  status.textContent=calc.error;
  output.textContent=calc.result===undefined?'—':money(calc.result);
  input.setAttribute('aria-invalid',String(!!calc.error));
  details.hidden=calc.result===undefined;
  for(const key of Object.keys(fields))fields[key].textContent=calc[key]===undefined?'':money(calc[key]);
 }
 const submit=e=>{e.preventDefault();render();};
 const clear=()=>{input.value='';render();};
 panel.querySelector('#adminCalcClear').onclick=()=>{clear();input.focus();};
 form.addEventListener('submit',submit);input.addEventListener('input',render);render();
 return ()=>{form.removeEventListener('submit',submit);input.removeEventListener('input',render);panel.querySelector('#adminCalcClear').onclick=null;clear();};
}
