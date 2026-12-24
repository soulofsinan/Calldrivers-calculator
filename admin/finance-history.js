import {money,reference,stamp,total} from '../model.js?v=3.3.15';

const india={timeZone:'Asia/Kolkata'};
const monthKey=new Intl.DateTimeFormat('en-CA',{...india,year:'numeric',month:'2-digit'});
const monthName=new Intl.DateTimeFormat('en-IN',{...india,year:'numeric',month:'long'});

export function matchFinanceRows(rows,profiles,displayName,status,search){
  const words=search.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return rows.filter(row=>{
    if(status&&row.status!==status)return false;
    if(!words.length)return true;
    const driver=profiles.get(row.uid);
    const values=[displayName(driver),driver?.username&&'@'+driver.username,reference(row.number),money(total(row.amounts))];
    const searchable=values.filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
    return words.every(word=>searchable.includes(word));
  });
}

export function groupFinanceRows(rows,field,sort){
  const groups=new Map();
  for(const row of rows){
    const date=new Date(row[field].toMillis()), parts=monthKey.formatToParts(date);
    const key=parts.find(x=>x.type==='year').value+'-'+parts.find(x=>x.type==='month').value;
    let group=groups.get(key);
    if(!group){group={key,name:monthName.format(date),rows:[],paid:0,pending:0};groups.set(key,group);}
    group.rows.push(row);
    group[row.status==='paid'?'paid':'pending']+=total(row.amounts);
  }
  return [...groups.values()].sort((a,b)=>sort==='oldest'?a.key.localeCompare(b.key):b.key.localeCompare(a.key));
}

export function drawFinanceList(list,rows,{field,sort,profiles,displayName,avatar,renderActions,empty}){
  const document=list.ownerDocument;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  const open=new Set([...list.querySelectorAll('details[open][data-record]')].map(item=>item.dataset.record));
  const focus=document.activeElement?.closest('summary')?.parentElement?.dataset.record;
  let restoreFocus;
  const content=document.createDocumentFragment();
  for(const group of groupFinanceRows(rows,field,sort)){
    const section=el('section',null,'finance-month'),header=el('header',null,'finance-month-header');
    const totals=el('p',null,'finance-month-totals');
    totals.append(el('span',money(group.paid)+' paid','finance-paid'),el('span',money(group.pending)+' pending'));
    header.append(el('h4',group.name),totals);section.append(header);
    for(const row of group.rows){
      const amount=total(row.amounts),paid=row.status==='paid',driver=profiles.get(row.uid),name=displayName(driver);
      const item=el('details',null,'finance-entry');item.dataset.record=row.id;item.open=open.has(row.id);
      const summary=el('summary'),who=el('span',null,'finance-entry-who'),value=el('span',null,'finance-entry-value');
      who.append(el('strong',name),el('span',stamp(row[field])+' IST','finance-entry-date'));
      value.append(el('strong',(paid&&amount>0?'+':'')+money(amount),paid?'finance-paid':''),el('span',paid?'Paid':'Pending','finance-entry-status'));
      summary.append(avatar(row.uid,name),who,value);
      if(row.id===focus)restoreFocus=summary;
      const details=el('div',null,'finance-entry-details');
      const lines=el('dl');
      const line=(label,text)=>{if(text)lines.append(el('dt',label),el('dd',text));};
      line('Reference',reference(row.number));line('Username',driver?.username?'@'+driver.username:'');line('Amounts entered',row.amounts.map(money).join(' + '));
      if(field!=='createdAt')line('Calculated',stamp(row.createdAt)+' IST');
      if(paid&&row.paidAt&&field!=='paidAt')line('Marked paid',stamp(row.paidAt)+' IST');
      const controls=el('div',null,'finance-entry-actions');renderActions(controls,row,amount,paid,name);
      details.append(lines);if(controls.childElementCount)details.append(controls);
      item.append(summary,details);section.append(item);
    }
    content.append(section);
  }
  list.replaceChildren(rows.length?content:el('p',empty,'finance-empty'));
  restoreFocus?.focus({preventScroll:true});
}
