// The standalone calculator has its own preferences. Never change driver/admin receipts.
export const defaults = Object.freeze({deduction:5000,rate:3000}); // paise, hundredths of a percent
const maxAmount = 100000000000;
function scaled(value,max) {
  const text=String(value).trim();
  if(!/^\d+(\.\d{1,2})?$/.test(text))return null;
  const [whole,fraction='']=text.split('.');
  const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
}
export function parseSettings(deduction,rate){
  const d=scaled(deduction,maxAmount),r=scaled(rate,10000);
  return d===null||r===null?null:{deduction:d,rate:r};
}
export const validSettings=settings=>settings&&Number.isSafeInteger(settings.deduction)&&settings.deduction>=0&&settings.deduction<=maxAmount&&Number.isSafeInteger(settings.rate)&&settings.rate>=0&&settings.rate<=10000;
export const displayValue=n=>(n/100).toFixed(2).replace(/\.?0+$/,'');
export const money=p=>'₹'+(p/100).toFixed(2);

export function calculate(text,settings=defaults){
 const value=text.trim(),entries=value.split(/[+\s,]+/).filter(Boolean);
 if(!validSettings(settings))return {error:'Set a valid deduction and percentage.'};
 if(!value)return {error:''};
 if(entries.length>20)return {error:'Enter up to 20 amounts.'};
 const amounts=entries.map(s=>scaled(s,maxAmount));
 if(!amounts.length||amounts.some(p=>p===null||p<settings.deduction))
   return {error:'Enter valid amounts of ₹'+displayValue(settings.deduction)+' or more, with up to two decimal places.'};
 const gross=amounts.reduce((sum,p)=>sum+p,0),deduction=amounts.length*settings.deduction,net=gross-deduction;
 // Exact integer paise; percentage in basis points. Round once after all entries.
 const result=Number((BigInt(net)*BigInt(settings.rate)+5000n)/10000n);
 return {error:'',gross,deduction,net,result};
}
