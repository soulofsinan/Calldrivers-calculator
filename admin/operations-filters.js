// View-only predicates; do not grant access or infer readiness from stale GPS.
const clean=value=>String(value??'').normalize('NFKC').trim().toLowerCase();
export const onlyDigits=value=>String(value??'').replace(/[^0-9]/g,'');
export const emptyTripFilters=()=>({phone:'',from:'',through:''});
export function driverBucket(driver,isApproved,isReady,assignmentStatus){
  if(driver?.status==='blocked')return 'blocked';
  if(!isApproved)return 'pending';
  if(assignmentStatus==='started'||assignmentStatus==='accepted')return 'on-trip';
  if(assignmentStatus==='offered')return 'offered';
  if(isReady)return 'ready';
  return 'offline';
}
const bucketOrder=['pending','ready','on-trip','offered','offline','blocked'];
export const driverBucketOrder=bucket=>bucketOrder.indexOf(bucket);
export const driverBucketLabel=bucket=>({
 pending:'Pending review',ready:'Ready for trip','on-trip':'On trip',offered:'Trip offered',
 offline:'Off duty / offline',blocked:'Blocked'
})[bucket]||'Unknown';
export function matchesDriver(driver,name,search){
  const term=clean(search);
  if(!term)return true;
  const compact=term.replace(/[()\s.+-]/g,'');
  return clean(name).includes(term)||clean(driver?.username).includes(term.replace(/^@/,''))&&term!=='@'||
      (/^\d+$/.test(compact)&&onlyDigits(driver?.phone).includes(compact));
}
function dayTime(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return NaN;
  const utc=Date.parse(date+'T00:00:00Z');
  return Number.isFinite(utc)&&new Date(utc).toISOString().slice(0,10)===date?utc-19800000:NaN;
}
export function tripDateBounds(from,through){
  const start=from?dayTime(from):null,end=through?dayTime(through):null;
  if(Number.isNaN(start)||Number.isNaN(end)||start!==null&&end!==null&&start>end)return null;
  return [start,end===null?null:end+86400000];
}
export function filterTripRows(rows,{phone='',from='',through=''}={}){
  const digits=onlyDigits(phone),bounds=tripDateBounds(from,through);
  if(bounds===null||(phone.trim()&&!digits))return [];
  const [start,end]=bounds;
  return rows.filter(({trip})=>{
    if(digits&&!onlyDigits(trip.customerPhone).includes(digits))return false;
    if(start===null&&end===null)return true;
    const timestamp=trip.updatedAt?.toMillis?.();
    return Number.isFinite(timestamp)&&(start===null||timestamp>=start)&&(end===null||timestamp<end);
  });
}
