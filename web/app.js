import { mountAdminCalculator } from '../admin/calculator.js?v=3.2.4';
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
    status.textContent='Ready offline. No login. Nothing saved or sent.';
  }).catch(() => { status.textContent='No login. Nothing saved or sent. Offline setup unavailable; connect to reload.'; });
} else status.textContent='No login. Nothing saved or sent. Offline installation not supported by this browser.';
