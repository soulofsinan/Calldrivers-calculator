const themeChoices = ['dark','light','system'];
export function resolveAppearance(preference, darkSystem = false) {
  return preference === 'system' ? (darkSystem ? 'dark' : 'light') : preference === 'light' ? 'light' : 'dark';
}
export function setupAppearance(key, d = document) {
  const win = d.defaultView, root = d.documentElement, theme = d.getElementById('theme');
  const darkSystem = win?.matchMedia?.('(prefers-color-scheme: dark)');
  let storage, saved;
  try { storage = win?.localStorage; saved = storage?.getItem(key); } catch {}
  let choice = themeChoices.includes(saved) ? saved : 'dark';
  function render() {
    const resolved = resolveAppearance(choice, darkSystem?.matches);
    root.dataset.theme = resolved;
    const meta = d.getElementById('themeColor');
    if (meta) meta.content = resolved === 'dark' ? '#090c10' : '#ffffff';
    if (theme) theme.value = choice;
  }
  function choose(next) {
    if (!themeChoices.includes(next)) return;
    choice = next;
    try { storage?.setItem(key, choice); } catch {}
    render();
  }
  if (theme) theme.onchange = () => choose(theme.value);
  darkSystem?.addEventListener?.('change', render);
  win?.addEventListener?.('storage', event => {
    if (event.key === key || event.key === null) {
      choice = themeChoices.includes(event.newValue) ? event.newValue : 'dark';
      render();
    }
  });
  render();
  return {choose};
}

export function supportReport({app, version, online, appearance}) {
  return ['Call Drivers support report', 'App: ' + (app === 'admin' ? 'CD Admin' : 'CD Drivers'),
    'Version: ' + (/^v?\d+\.\d+\.\d+$/.test(version || '') ? version : 'Unknown'),
    'Connection: ' + (online === false ? 'Offline' : online === true ? 'Browser reports online' : 'Unknown'),
    'Appearance: ' + (themeChoices.includes(appearance) ? appearance : 'Unknown'),
    'Describe what happened (leave out account details):'].join('\n');
}

export function versionCompare(installed, published) {
  const parse = value => /^v?\d+\.\d+\.\d+$/.test(value || '') ? value.replace(/^v/,'').split('.').map(Number) : null;
  const current = parse(installed), latest = parse(published);
  if (!current || !latest) return null;
  for (let i = 0; i < 3; i++) if (current[i] !== latest[i]) return latest[i] > current[i] ? 1 : -1;
  return 0;
}

export function permissionIntro(app, store, remembered = new Set()) {
  const key = (uid) => 'cd-settings-intro:' + app + ':' + uid;
  return {
    shouldShow(uid) {
      if (!uid || remembered.has(uid)) return false;
      try { return store?.getItem(key(uid)) !== 'seen'; } catch { return true; }
    },
    remember(uid) {
      if (!uid) return;
      remembered.add(uid);
      try { store?.setItem(key(uid), 'seen'); } catch { /* Private browser mode. */ }
    },
  };
}

export function notificationPlatform(agent = '', touchPoints = 0) {
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && touchPoints > 1)) return 'apple';
  return /Android/i.test(agent) ? 'android' : 'desktop';
}

const notificationSteps = {
  apple: [
    'Open Call Drivers in Safari, tap Share, then Add to Home Screen. Launch it using the new icon.',
    'If you previously blocked alerts, open iPhone or iPad Settings → Notifications → CD Drivers or CD Admin, then turn on Allow Notifications if the app appears.',
    'Return to Call Drivers → Settings → Notifications to enable device alerts. If the Home Screen app is not listed yet, tap Enable device alerts once in that app.',
  ],
  android: [
    'Open Call Drivers in Chrome. Tap the site information icon by the address bar, then Permissions → Notifications → Allow.',
    'If Chrome notifications are off for the whole phone, enable them under Android Settings → Apps → Chrome → Notifications.',
    'Return to Call Drivers → Settings → Notifications to enable device alerts.',
  ],
  desktop: [
    'Open the website’s permissions from the site information icon by the address bar. Set Notifications to Allow.',
    'In Safari on Mac, check Safari → Settings → Websites → Notifications instead.',
    'If your computer has also blocked browser notifications, allow them in the computer’s system notifications settings. Return to Call Drivers → Settings → Notifications to enable device alerts.',
  ],
};

const gear = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path stroke-linecap="round" stroke-linejoin="round" d="M10 2.9h4l.6 2.2 1.8 1 2.2-.6 2 3.5-1.6 1.7v2l1.6 1.7-2 3.5-2.2-.6-1.8 1-.6 2.2h-4l-.6-2.2-1.8-1-2.2.6-2-3.5 1.6-1.7v-2L3.4 9l2-3.5 2.2.6 1.8-1z"/></svg>';

const settingsIcons = {
  moon:'<path d="M20.6 14.1A8.7 8.7 0 0 1 9.9 3.4a8.9 8.9 0 1 0 10.7 10.7Z"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9m-8 12c.5 1.2 3.5 1.2 4 0"/>',
  help:'<circle cx="12" cy="12" r="8.8"/><path d="M9.1 9.1a3 3 0 0 1 5.8 1.1c0 2-3 2.1-3 4m.1 3h.01"/>',
  pin:'<path d="M19 10a7 7 0 1 0-14 0c0 4 7 10 7 10s7-6 7-10Z"/><circle cx="12" cy="10" r="2.25"/>',
  account:'<circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/>',
};

export function mountAppSettings({ app, onOpenRide = () => {}, onOpenProfile, getProfile, getLocationStatus, onOpenSupport,
  requestNotifications, enableSound, inlineHost, onOpenSettings, onCloseSettings, document: d = document }) {
  const opener = d.getElementById('openSettings');
  const node = (type, label, className) => {
    const el = d.createElement(type);
    if (label) el.textContent = label;
    if (className) el.className = className;
    if (type === 'button') el.type = 'button';
    return el;
  };
  function icon(name) {
    const el = node('span', null, 'cd-setting-icon cd-setting-icon--' + name);
    el.setAttribute('aria-hidden','true');
    el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + settingsIcons[name] + '</svg>';
    return el;
  }
  function rowLabel(text, key) {
    const label = node('span', null, 'cd-setting-label');
    label.append(icon(key), node('span', text));
    return label;
  }
  const dialog = node(inlineHost ? 'section' : 'dialog', null, 'cd-settings-page' + (inlineHost ? ' cd-settings-inline' : ''));
  if (inlineHost) dialog.hidden = true;
  const isOpen = () => inlineHost ? !dialog.hidden : dialog.open;
  function closePage() {
    if (!isOpen()) return;
    if (inlineHost) { dialog.hidden = true; dialog.dispatchEvent(new Event('close')); }
    else dialog.close();
  }
  dialog.id = 'appSettings';
  dialog.setAttribute('aria-labelledby','cd-settings-title');
  const header = node('div', null, 'cd-settings-header');
  const back = node('button', inlineHost ? 'Back' : 'Done', 'cd-settings-done');
  const title = node('h2', 'Settings');
  title.id = 'cd-settings-title';
  header.append(title);
  if (!inlineHost || onCloseSettings) header.append(back);
  if (inlineHost) back.setAttribute('aria-label','Back to app pages');
  const appearance = node('section', null, 'cd-settings-group cd-settings-appearance');
  const heading = node('h3','Appearance');
  const appearanceRow = node('div', null, 'cd-settings-row');
  const theme = node('select', null, 'cd-settings-choice');
  theme.id = 'theme';
  theme.setAttribute('aria-label','Color theme');
  for (const [value, text] of [['dark','Dark'],['light','Light'],['system','System']]) {
    const option = node('option',text);
    option.value = value;
    theme.append(option);
  }
  theme.value = resolveAppearance(d.documentElement.dataset.theme);
  appearanceRow.append(rowLabel('Color theme','moon'),theme);
  appearance.append(heading, appearanceRow);
  const alerts = node('section', null, 'cd-settings-group cd-settings-permissions');
  const chatControls = node('div', null, 'cd-settings-chat-controls');
  const chatHelp = node('p', app === 'driver' ? 'In-app banners show new private messages and trip offers. The sound setting applies to both. Device alerts for private messages work while the app is running.' : 'In-app banners and sound let you know about new private messages. Device alerts work while the app is running.', 'cd-settings-note');
  const unavailable = node('p', 'Chat preferences unlock when your account has access to private chat.', 'cd-settings-note');
  const guide = node('details',null,'cd-notification-guide');
  const guideTitle = node('summary',null,'cd-settings-row cd-settings-link');
  guideTitle.append(rowLabel('Notification settings guide','help'));
  const guideBody = node('div',null,'cd-notification-guide-content');
  const instructions = node('ol',null,'cd-notification-steps');
  const platform = node('select',null,'cd-notification-platform');
  const platformLabel = node('label','Device');
  platform.id = 'cd-notification-platform';
  platformLabel.htmlFor = platform.id;
  for (const [key, label] of Object.entries({apple:'iPhone / iPad', android:'Android', desktop:'Computer'})) {
    const option = node('option',label);
    option.value = key;
    platform.append(option);
  }
  const nav = d.defaultView?.navigator;
  platform.value = notificationPlatform(nav?.userAgent, nav?.maxTouchPoints);
  function refreshGuide() {
    instructions.replaceChildren(...notificationSteps[platform.value].map((step) => node('li',step)));
  }
  platform.onchange = refreshGuide;
  refreshGuide();
  guideBody.append(node('p','This web app cannot open system settings. Follow these steps if notifications were denied or the browser did not ask.', 'cd-settings-note'),platformLabel,platform,instructions,
    node('p','Device alerts require Call Drivers to be running; in-app alerts still work without notification permission.', 'cd-settings-note'));
  guide.append(guideTitle,guideBody);
  const alertTitle = node('h3',null,'cd-settings-notification-title');
  alertTitle.append(icon('bell'), node('span','Notifications'));
  const backgroundControls = node('div',null,'cd-settings-background');
  alerts.append(alertTitle,chatControls,chatHelp,unavailable,guide,backgroundControls);
  dialog.append(header);
  let accountGroup, refreshProfile = () => {};
  if (typeof onOpenProfile === 'function') {
    accountGroup = node('section', null, 'cd-settings-group cd-settings-account');
    const accountRow = node('button', null, 'cd-settings-row cd-settings-link');
    const copy = node('span',null,'cd-setting-label');
    const portrait = node('span',null,'cd-settings-account-portrait');
    const fallback=icon('account'), avatar=node('img'); avatar.alt=''; avatar.hidden=true;
    portrait.append(fallback,avatar);
    const identity=node('span',null,'cd-settings-account-identity');
    const profileLabel = inlineHost ? 'Profile Settings' : 'Profile';
    const name=node('strong',profileLabel,'cd-settings-account-name');
    const role=app === 'admin' ? 'Admin account' : 'Driver account';
    const subtitle=node('small',role,'cd-settings-account-subtitle');
    identity.append(name,subtitle);copy.append(portrait,identity);accountRow.append(copy);
    accountRow.setAttribute('aria-label',profileLabel);
    refreshProfile = (visible=true) => {
      let info={};
      if(visible && typeof getProfile==='function')try{info=getProfile()||{};}catch{}
      name.textContent=inlineHost ? profileLabel : info.name || profileLabel;
      subtitle.textContent=inlineHost ? (info.name && info.name !== 'Profile' ? info.name : role) : info.subtitle || role;
      const src=typeof info.avatar==='string' && info.avatar.startsWith('blob:')?info.avatar:'';
      avatar.hidden=!src;fallback.hidden=!!src;
      if(src)avatar.src=src;else avatar.removeAttribute('src');
      accountRow.setAttribute('aria-label',profileLabel+(info.name&&info.name!=='Profile'?' '+info.name:''));
    };
    accountRow.onclick = () => { if (!inlineHost) closePage(); onOpenProfile(); };
    accountGroup.append(accountRow);
    accountGroup.hidden = true;
    dialog.append(accountGroup);
  }
  const group = title => {
    const section = node('section', null, 'cd-settings-group cd-settings-diagnostics');
    section.append(node('h3', title));
    return section;
  };
  const row = (label, key, value) => {
    const line = node('div',null,'cd-settings-row');
    line.append(rowLabel(label,key), value);
    return line;
  };
  const details = (label, key, body) => {
    const section = node('details',null,'cd-notification-guide');
    const summary = node('summary',null,'cd-settings-row cd-settings-link');
    summary.append(rowLabel(label,key));
    section.append(summary,body);
    return section;
  };
  const actionLink = (label, key, action) => {
    const button = node('button',null,'cd-settings-row cd-settings-link');
    button.append(rowLabel(label,key));
    button.onclick = action;
    return button;
  };
  const connectivity = group(app === 'driver' ? 'Location & connection' : 'Connection');
  const onlineValue = node('span',null,'cd-settings-value');
  connectivity.append(row('Network','account',onlineValue));
  let gpsValue, gpsNote, gpsPermission, rideShortcut, permissionRead = 0;
  if (app === 'driver') {
    gpsValue = node('span',null,'cd-settings-value');
    gpsNote = node('p',null,'cd-settings-note');
    gpsPermission = node('span',null,'cd-settings-value');
    rideShortcut = actionLink('Open Ride','pin',() => { closePage(); onOpenRide(); });
    connectivity.append(row('GPS','pin',gpsValue),gpsNote,row('Location permission','pin',gpsPermission),rideShortcut);
  }
  function refreshDiagnostics() {
    onlineValue.textContent = nav?.onLine === false ? 'Offline' : nav?.onLine === true ? 'Browser online' : 'Unknown';
    if (!gpsValue) return;
    let gps = {};
    if (access) try { gps = getLocationStatus?.() || {}; } catch {}
    gpsValue.textContent = access ? gps.title || 'No active GPS session' : 'Not available';
    gpsNote.textContent = access ? gps.detail || 'Open Ride and tap Ready for trip to request location or start sharing.' : 'GPS is available only to approved drivers.';
    rideShortcut.hidden = !access;
  }
  function readLocationPermission() {
    if (!gpsPermission) return;
    const request = ++permissionRead;
    gpsPermission.textContent = access ? 'Not reported' : 'Not available';
    if (!access) return;
    try {
      // Read permission state only. Permissions.query never asks for a GPS fix.
      nav?.permissions?.query?.({name:'geolocation'}).then(result => {
        if (request !== permissionRead || !access) return;
        gpsPermission.textContent = ({granted:'Allowed',denied:'Blocked',prompt:'Ask when needed'})[result?.state] || 'Not reported';
      }).catch(() => {});
    } catch {}
  }

  const privacy = group('Privacy & permissions');
  const privacyBody = node('div',null,'cd-notification-guide-content');
  privacyBody.append(node('p','Device permissions are controlled by your browser or system. Settings here never starts GPS, and only an explicit alert action can request notifications.','cd-settings-note'));
  if (app === 'driver') privacyBody.append(node('p','Your location is shared with Call Drivers while on duty or tracking a trip in the foreground. Going off duty or finishing the trip stops sharing. When prompted, select Allow and enable Precise Location if offered.','cd-settings-note'));
  if (app === 'driver') privacyBody.append(node('p','If location is blocked, turn on Location Services in your device settings and allow location for this app or website. On Android, also check Chrome’s site permissions. Then return to Ride.','cd-settings-note'));
  privacy.append(details('Permission guide','help',privacyBody));

  const help = group('Help & support');
  let supportLink;
  if (app === 'driver' && typeof onOpenSupport === 'function') {
    supportLink = actionLink('Contact Admin','account',()=> { if(access) { closePage(); onOpenSupport(); } });
    help.append(supportLink);
  }
  const reportText = node('textarea',null,'cd-settings-report');
  reportText.rows = 6;
  reportText.readOnly = true;
  reportText.setAttribute('aria-label','Support report text');
  reportText.hidden = true;
  const copyNote = node('p','No names, account IDs, GPS coordinates or messages are included.','cd-settings-note');
  copyNote.setAttribute('role','status');
  const docVersion = () => d.querySelector?.('.version-footer')?.textContent.trim() || '';
  help.append(actionLink('Copy support report','help',async () => {
    reportText.value = supportReport({app, version:docVersion(), online:nav?.onLine, appearance:theme.value});
    try {
      if (!nav?.clipboard) throw Error();
      await nav.clipboard.writeText(reportText.value);
      reportText.hidden = true;
      copyNote.textContent = 'Copied. Describe the issue before you share it. No personal details are included.';
    } catch {
      reportText.hidden = false;
      reportText.focus();
      reportText.select();
      copyNote.textContent = 'Copy this report manually. Describe the issue before you share it.';
    }
  }),reportText,copyNote);

  const about = group('About & updates');
  const versionValue = node('span',docVersion() || 'Unknown','cd-settings-value');
  const updateNote = node('p','Checks the public app page without modifying your account or data.','cd-settings-note');
  updateNote.setAttribute('role','status');
  const win = d.defaultView;
  const reload = node('button','Reload app','cd-settings-action');
  reload.hidden = true;
  reload.onclick = () => win?.location.reload();
  const checkUpdate = actionLink('Check for updates','help',async () => {
    if (nav?.onLine === false) { updateNote.textContent = 'Reconnect to check for updates.'; return; }
    checkUpdate.disabled = true;
    reload.hidden = true;
    updateNote.textContent = 'Checking the published app…';
    try {
      const page = new URL(win.location.pathname,win.location.origin);
      const response = await win.fetch(page.href,{cache:'no-store',credentials:'omit',redirect:'error'});
      if (!response.ok) throw Error();
      const remote = new win.DOMParser().parseFromString(await response.text(),'text/html').querySelector('.version-footer')?.textContent.trim();
      const hasUpdate = versionCompare(docVersion(),remote);
      if (hasUpdate === null) throw Error();
      if (hasUpdate === 1) { updateNote.textContent = 'Update available: ' + remote + '. Reload when you have finished any unsaved work.'; reload.hidden = false; }
      else updateNote.textContent = hasUpdate === 0 ? 'This is the latest published version.' : 'The published version is older than this session.';
    } catch { updateNote.textContent = 'Could not check the published version. Try again when connected.'; }
    finally { checkUpdate.disabled = false; }
  });
  about.append(row(app === 'admin' ? 'CD Admin' : 'CD Drivers','account',versionValue),checkUpdate,reload,updateNote);
  dialog.append(appearance,alerts,connectivity,privacy,help,about);
  const refreshOpenDiagnostics = () => { if (isOpen()) refreshDiagnostics(); };
  for (const event of ['online','offline','cd-gps-status']) win?.addEventListener?.(event,refreshOpenDiagnostics);


  const start = node('dialog', null, 'cd-settings-intro');
  start.setAttribute('aria-labelledby','cd-settings-intro-title');
  const introTitle = node('h2','Set up this device');
  introTitle.id = 'cd-settings-intro-title';
  const introBody = node('p','Device alerts for private chat are optional and work only while the app is running.');
  const startActions = node('div', null, 'cd-settings-intro-actions');
  const later = node('button','Not now', 'cd-settings-action');
  const go = node('button','Open settings', 'cd-settings-action cd-settings-primary');
  startActions.append(later,go);
  const permissionActions = node('div',null,'cd-settings-permission-actions');
  const feedback = node('p',null,'cd-settings-note');
  feedback.setAttribute('role','status');
  const permissionButtons = [];
  function addPermission(name, ask, success, unavailable) {
    if (!ask) return;
    const btn = node('button', name, 'cd-settings-action');
    permissionActions.append(btn);
    permissionButtons.push(btn);
    btn.onclick = async () => {
      if (!introUid || !access || btn.dataset.attempted === 'yes') return;
      const uid = introUid;
      btn.dataset.attempted = 'yes';
      btn.disabled = true;
      feedback.textContent = 'Waiting for your browser…';
      try {
        // Call before the first await to preserve browser gesture authorization.
        const granted = await ask();
        if (uid !== introUid || !access) return;
        feedback.textContent = granted ? success : unavailable;
      } catch {
        if (uid === introUid && access) feedback.textContent = unavailable;
      }
    };
  }
  addPermission('Enable chat sound', enableSound, 'Chat sound enabled while the app is running.', 'Chat sound was not enabled. You can turn it on in Settings.');
  addPermission('Enable device alerts', requestNotifications, 'Device alerts enabled while the app is running.',
    'Device alerts were not enabled. Open settings and select Notification settings guide; in-app alerts still work.');
  start.append(introTitle,introBody,permissionActions,feedback,startActions);
  if (inlineHost) { inlineHost.append(dialog); d.body.append(start); }
  else d.body.append(dialog,start);

  let storage, introUid, access = false;
  try { storage = d.defaultView.localStorage; } catch { /* Storage denied. */ }
  const introState = permissionIntro(app, storage);
  opener.innerHTML = gear;
  if (!inlineHost) opener.setAttribute('aria-haspopup','dialog');
  function open() {
    refreshProfile(access);
    refreshDiagnostics();
    if (!isOpen()) { if (inlineHost) dialog.hidden = false; else dialog.showModal(); }
    readLocationPermission();
  }
  function finishIntro() {
    introState.remember(introUid);
    introUid = null;
    if (start.open) start.close();
  }
  opener.onclick = inlineHost ? onOpenSettings : open;
  back.onclick = inlineHost ? onCloseSettings : closePage;
  later.onclick = finishIntro;
  go.onclick = () => { finishIntro(); if (inlineHost) onOpenSettings?.(); else open(); };
  start.addEventListener('cancel', finishIntro);
  return {
    chatControls, backgroundControls,
    showPage(visible) { if (visible) open(); else closePage(); },
    setAccess(allowed) {
      access = !!allowed;
      chatHelp.hidden = !allowed;
      unavailable.hidden = !!allowed;
      if (supportLink) supportLink.hidden = !allowed;
      refreshDiagnostics();
      if (isOpen()) readLocationPermission();
      if (inlineHost && !allowed) closePage();
      if (accountGroup) { accountGroup.hidden = !allowed; if(!allowed||isOpen())refreshProfile(allowed); }
      if (!allowed && start.open) {
        introUid = null;
        start.close();
      }
    },
    showPermissions(uid) {
      if (!access || !introState.shouldShow(uid) || start.open || isOpen()) return;
      introUid = uid;
      feedback.textContent = '';
      for (const btn of permissionButtons) {
        delete btn.dataset.attempted;
        btn.disabled = false;
      }
      start.showModal();
    },
  };
}
