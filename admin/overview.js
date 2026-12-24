import {approved,money,total,today} from '../model.js?v=3.3.13';
const DAY=86400000;
export function dateAt(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return null;const d=new Date(s+'T00:00:00+05:30');return Number.isFinite(+d)&&istDate(d)===s?d:null;}
export const istDate=(d)=>new Date(+d+19800000).toISOString().slice(0,10);
export function rangeBounds(start,end){const a=dateAt(start),b=dateAt(end);return a&&b&&a<=b?[a,new Date(+b+DAY)]:null;}
export function overviewBounds(date=today()){const end=+dateAt(date)+DAY;return [new Date(end-60*DAY),new Date(end)];}
const ms=t=>t?.toMillis?.()??(t instanceof Date?+t:NaN);
export function financeSummary(rows,date=today()){
 const [start,end]=overviewBounds(date),cut=+end-30*DAY, first=+end-14*DAY;
 let current=0,previous=0,paid=0,count=0;
 const days=Array.from({length:14},(_,i)=>({date:istDate(first+i*DAY),total:0}));
 for(const r of rows){const d=ms(r.createdAt);if(!Number.isFinite(d)||d<+start||d>=+end||!Array.isArray(r.amounts)||!r.amounts.length||!r.amounts.every(Number.isSafeInteger))continue;const v=total(r.amounts);if(d<cut){previous+=v;continue;}current+=v;count++;if(r.status==='paid')paid+=v;if(d>=first)days[Math.floor((d-first)/DAY)].total+=v;}
 return {current,previous,paid,pending:current-paid,count,days,growth:previous>0?(current-previous)/previous*100:null};
}
export function renderOverview(root,profiles,ready,rows,{loading=false,error=false}={}){
 const el=(tag,v,cls)=>{const x=root.ownerDocument.createElement(tag);if(v!==undefined)x.textContent=v;if(cls)x.className=cls;return x;};
 const driver=[...profiles.entries()].filter(([,d])=>!['deleted','guest'].includes(d.status)), live=driver.filter(([uid])=>ready(uid)).length;
 const approvedCount=driver.filter(([,d])=>approved(d)).length;
 const metrics=(items)=>{const n=el('dl',undefined,'overview-metrics');for(const [label,value] of items){const box=el('div');box.append(el('dt',label),el('dd',String(value)));n.append(box);}return n;};
 const statusChart=el('div',undefined,'overview-graph');for(const [label,value] of [['Ready',live],['Offline',approvedCount-live],['Awaiting approval',driver.filter(([,d])=>d.status==='pending').length],['Blocked',driver.filter(([,d])=>d.status==='blocked').length]]){const row=el('div',undefined,'overview-bar overview-driver-bar');const bar=el('meter');bar.min=0;bar.max=Math.max(1,driver.length);bar.value=value;bar.setAttribute('aria-label',label+': '+value);row.append(el('span',label),bar,el('strong',String(value)));statusChart.append(row);}
 const newDrivers=driver.filter(([,d])=>{const t=ms(d.createdAt);return t>=+overviewBounds()[1]-30*DAY&&t<+overviewBounds()[1];}).length;
 root.replaceChildren(el('h2','Driver overview'),metrics([['Registered',driver.length],['Approved',approvedCount],['Ready for trip',live],['Approved · offline',approvedCount-live],['Awaiting approval',driver.filter(([,d])=>d.status==='pending').length],['Blocked',driver.filter(([,d])=>d.status==='blocked').length],['New registrations · 30 days',newDrivers]]),statusChart,el('h2','Finance • last 30 days'));
 if(loading||error){root.append(el('p',error?'Finance overview unavailable. Open Finance to try again.':'Loading finance…'));return;}
 const r=financeSummary(rows);root.append(metrics([['Calculated',money(r.current)],['Paid',money(r.paid)],['Pending',money(r.pending)],['Transactions',r.count]]));
 const split=el('div',undefined,'overview-graph');for(const [label,value] of [['Paid',r.paid],['Pending',r.pending]]){const row=el('div',undefined,'overview-bar');const bar=el('meter');bar.min=0;bar.max=Math.max(1,r.current);bar.value=Math.max(0,value);bar.setAttribute('aria-label',label+': '+money(value));row.append(el('span',label),bar,el('strong',money(value)));split.append(row);}root.append(split);
 root.append(el('p',r.growth===null?'Growth not available: no amount in the previous 30 days.':(r.growth>0?'+':'')+r.growth.toFixed(1)+'% vs previous 30 days (calculation totals).'));
 const graph=el('div',undefined,'overview-graph'),max=Math.max(1,...r.days.map(d=>d.total));for(const day of r.days){const row=el('div',undefined,'overview-bar');const bar=el('meter');bar.min=0;bar.max=max;bar.value=Math.max(0,day.total);bar.setAttribute('aria-label',day.date+': '+money(day.total));row.append(el('span',day.date.slice(5)),bar,el('strong',money(day.total)));graph.append(row);}root.append(el('h3','Daily calculations • last 14 days, IST'),graph);
}
export function contactData(profiles){const result=new Map();for(const d of profiles.values()){if(['deleted','guest'].includes(d.status)) continue;const name=String(d.name??'').replace(/[\x00-\x1f\x7f]/g,' ').trim();let phone=String(d.phone??'').trim().replace(/[ ()-]/g,'');if(/^\d{10}$/.test(phone))phone='+91'+phone;if(!name||!/^\+?\d{7,15}$/.test(phone))continue;if(!result.has(phone))result.set(phone,{name,phone});}return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name));}
const csv=v=>'"'+(/^[=+\-@]/.test(v)?"'":"")+v.replace(/"/g,'""')+'"';
export const contactsCsv=records=>'Name,Phone\r\n'+records.map(({name,phone})=>[csv(name),csv(phone)].join(',')).join('\r\n')+(records.length?'\r\n':'');
const vcard=v=>v.replace(/\\/g,'\\\\').replace(/[,;]/g,'\\$&');
function fold(line){let out='',n=0;const encoder=new TextEncoder();for(const c of line){const bytes=encoder.encode(c).length;if(n+bytes>75){out+='\r\n ';n=1;}out+=c;n+=bytes;}return out;}
export const contactsVcard=records=>records.map(({name,phone})=>['BEGIN:VCARD','VERSION:3.0','FN:'+vcard(name),'N:;'+vcard(name)+';;;','TEL;TYPE=CELL:'+phone,'END:VCARD'].map(fold).join('\r\n')+'\r\n').join('');
export function downloadContacts(profiles,format){const contacts=contactData(profiles);if(!contacts.length)return 0;const isCSV=format==='csv';const blob=new Blob([isCSV?'\ufeff':'',isCSV?contactsCsv(contacts):contactsVcard(contacts)],{type:isCSV?'text/csv;charset=utf-8':'text/vcard;charset=utf-8'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Call-Drivers-Contacts.'+(isCSV?'csv':'vcf');a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return contacts.length;}
