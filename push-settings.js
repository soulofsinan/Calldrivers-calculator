import {createPushRegistration} from './cdp-push.js?v=3.3.10';
// Separate from in-app sound and notification settings. Never prompt outside
// the explicit button action.
export function mountPushSettings(parent,config){
 const d=parent.ownerDocument,m=(tag,text,cls)=>{const el=d.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;if(tag==='button')el.type='button';return el;};
 const api=createPushRegistration(config),section=m('section',null,'cd-settings-push'),enable=m('button','Enable background alerts','cd-settings-action'),disable=m('button','Disable background alerts','cd-settings-action'),status=m('p','','small');
 status.setAttribute('role','status');section.append(m('h4','Background notifications'),m('p','When configured, background alerts can deliver generic chat and trip updates. On iPhone/iPad, launch from the Home Screen.','cd-settings-note'),enable,disable,status);parent.append(section);
 let uid=null,generation=0;
 function show(result){const s=result?.status;status.textContent=({enabled:'Background alerts enabled on this device.',unconfigured:'Not configured for this deployment. Alerts will not arrive while the app is closed. In-app alerts still work.',unsupported:'Background alerts are not supported in this browser. Try the installed app.',denied:'Notifications are disabled in device settings.',unavailable:'Unable to connect background alerts. Check the connection and try again.','not-enabled':'Background alerts are off.','signed-out':'Sign in to enable background alerts.'})[s]||'Background alerts are off.';enable.hidden=disable.hidden=s==='unconfigured';enable.disabled=!api.configured();disable.disabled=s!=='enabled';}
 function open(next){if(uid===next)return;uid=next;const gen=++generation;section.hidden=false;show({status:api.configured()?'not-enabled':'unconfigured'});void api.restore().then(r=>{if(gen===generation&&uid===next)show(r);});}
 async function close(){const old=uid;uid=null;++generation;section.hidden=true;if(old)await api.disable(old);}
 enable.onclick=()=>{const gen=generation;enable.disabled=true;void api.enable().then(r=>{if(gen===generation)show(r);});};
 disable.onclick=async()=>{const gen=generation;disable.disabled=true;await api.disable(uid);if(gen===generation)show({status:'not-enabled'});};
 section.hidden=true;return {open,close};
}
