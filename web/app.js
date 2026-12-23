import { mountAdminCalculator } from '../admin/calculator.js?v=3.3.8';
mountAdminCalculator(document.getElementById('calculator'));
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
    status.textContent='Ready offline. No login. Nothing saved or sent.';
  }).catch(() => { status.textContent='No login. Nothing saved or sent. Offline setup unavailable; connect to reload.'; });
} else status.textContent='No login. Nothing saved or sent. Offline installation not supported by this browser.';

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
