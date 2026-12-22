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

export function mountAppSettings({ app, hasLocation = false, onOpenRide = () => {}, onOpenProfile, getProfile,
  requestNotifications, requestLocation, enableSound, document: d = document }) {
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
  const dialog = node('dialog', null, 'cd-settings-page');
  dialog.id = 'appSettings';
  dialog.setAttribute('aria-labelledby','cd-settings-title');
  const header = node('div', null, 'cd-settings-header');
  const back = node('button', 'Done', 'cd-settings-done');
  const title = node('h2', 'Settings');
  title.id = 'cd-settings-title';
  header.append(title,back);
  const appearance = node('section', null, 'cd-settings-group cd-settings-appearance');
  const heading = node('h3','Appearance');
  const appearanceRow = node('div', null, 'cd-settings-row');
  const theme = node('button', null, 'theme cd-settings-switch');
  theme.id = 'theme';
  theme.setAttribute('role','switch');
  theme.setAttribute('aria-label','Night mode');
  theme.setAttribute('aria-checked', String(d.documentElement.dataset.theme === 'dark'));
  appearanceRow.append(rowLabel('Night mode','moon'),theme);
  appearance.append(heading, appearanceRow);
  const alerts = node('section', null, 'cd-settings-group cd-settings-permissions');
  const chatControls = node('div', null, 'cd-settings-chat-controls');
  const chatHelp = node('p', 'Sound and device alerts are optional and only work while the app is open. Your device or browser controls notification permission.', 'cd-settings-note');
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
  alerts.append(alertTitle,chatControls,chatHelp,unavailable,guide);
  const location = node('section', null, 'cd-settings-group');
  let locationHelp, locationButton;
  if (hasLocation) {
    locationHelp = node('p','Your location is optional. Sharing only works while you are on duty. If location access was denied, change it in your phone or browser settings.', 'cd-settings-note');
    locationButton = node('button',null, 'cd-settings-row cd-settings-link');
    locationButton.append(rowLabel('Open Ride','pin'));
    locationButton.hidden = true;
    location.append(node('h3','Location'),locationHelp,locationButton);
  }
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
    const name=node('strong','Profile','cd-settings-account-name');
    const role=app === 'admin' ? 'Admin account' : 'Driver account';
    const subtitle=node('small',role,'cd-settings-account-subtitle');
    identity.append(name,subtitle);copy.append(portrait,identity);accountRow.append(copy);
    accountRow.setAttribute('aria-label','Profile');
    refreshProfile = (visible=true) => {
      let info={};
      if(visible && typeof getProfile==='function')try{info=getProfile()||{};}catch{}
      name.textContent=info.name||'Profile';
      subtitle.textContent=info.subtitle||role;
      const src=typeof info.avatar==='string' && info.avatar.startsWith('blob:')?info.avatar:'';
      avatar.hidden=!src;fallback.hidden=!!src;
      if(src)avatar.src=src;else avatar.removeAttribute('src');
      accountRow.setAttribute('aria-label','Profile'+(info.name?' '+info.name:''));
    };
    accountRow.onclick = () => { dialog.close(); onOpenProfile(); };
    accountGroup.append(accountRow);
    accountGroup.hidden = true;
    dialog.append(accountGroup);
  }
  dialog.append(appearance, alerts);
  if (hasLocation) dialog.append(location);

  const start = node('dialog', null, 'cd-settings-intro');
  start.setAttribute('aria-labelledby','cd-settings-intro-title');
  const introTitle = node('h2','Set up this device');
  introTitle.id = 'cd-settings-intro-title';
  const introBody = node('p', hasLocation ?
    'These permissions are optional. Location setup does not share your position. To share, go to Ride and choose Ready for trip.' :
    'Device alerts for private chat are optional and work only while the app is running.');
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
  if (hasLocation) addPermission('Allow location permission', requestLocation, 'Location permission granted. Your position was not saved or shared.', 'Location permission was not granted. You can review it in your phone or browser settings.');
  start.append(introTitle,introBody,permissionActions,feedback,startActions);
  d.body.append(dialog,start);

  let storage, introUid, access = false;
  try { storage = d.defaultView.localStorage; } catch { /* Storage denied. */ }
  const introState = permissionIntro(app, storage);
  opener.innerHTML = gear;
  opener.setAttribute('aria-haspopup','dialog');
  function open() {
    refreshProfile(access);
    if (!dialog.open) dialog.showModal();
  }
  function finishIntro() {
    introState.remember(introUid);
    introUid = null;
    if (start.open) start.close();
  }
  opener.onclick = open;
  back.onclick = () => dialog.close();
  later.onclick = finishIntro;
  go.onclick = () => { finishIntro(); open(); };
  start.addEventListener('cancel', finishIntro);
  if (locationButton) locationButton.onclick = () => { dialog.close(); onOpenRide(); };
  return {
    chatControls,
    setAccess(allowed) {
      access = !!allowed;
      chatHelp.hidden = !allowed;
      unavailable.hidden = !!allowed;
      if (locationButton) locationButton.hidden = !allowed;
      if (accountGroup) { accountGroup.hidden = !allowed; if(!allowed)refreshProfile(false); }
      if (!allowed && start.open) {
        introUid = null;
        start.close();
      }
    },
    showPermissions(uid) {
      if (!access || !introState.shouldShow(uid) || start.open || dialog.open) return;
      introUid = uid;
      feedback.textContent = '';
      for (const btn of permissionButtons) {
        delete btn.dataset.attempted;
        btn.disabled = false;
      }
      start.showModal();
    },
    setLocation(detail) {
      if (locationHelp && detail)
        locationHelp.textContent = detail;
    },
  };
}
