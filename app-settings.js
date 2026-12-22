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

export function mountAppSettings({ app, hasLocation = false, onOpenRide = () => {},
  requestNotifications, requestLocation, enableSound, document: d = document }) {
  const opener = d.getElementById('openSettings');
  const node = (type, label, className) => {
    const el = d.createElement(type);
    if (label) el.textContent = label;
    if (className) el.className = className;
    if (type === 'button') el.type = 'button';
    return el;
  };
  const dialog = node('dialog', null, 'cd-settings-page');
  dialog.id = 'appSettings';
  dialog.setAttribute('aria-labelledby','cd-settings-title');
  const header = node('div', null, 'cd-settings-header');
  const back = node('button', 'Done', 'cd-settings-done');
  const title = node('h2', 'Settings');
  title.id = 'cd-settings-title';
  header.append(title,back);
  const appearance = node('section', null, 'cd-settings-group');
  const heading = node('h3','Appearance');
  const appearanceRow = node('div', null, 'cd-settings-row');
  const theme = node('button', null, 'theme cd-settings-switch');
  theme.id = 'theme';
  theme.setAttribute('role','switch');
  theme.setAttribute('aria-label','Night mode');
  theme.setAttribute('aria-checked', String(d.documentElement.dataset.theme === 'dark'));
  appearanceRow.append(node('span','Night mode'),theme);
  appearance.append(heading, appearanceRow);
  const alerts = node('section', null, 'cd-settings-group cd-settings-permissions');
  const chatControls = node('div', null, 'cd-settings-chat-controls');
  const chatHelp = node('p', 'Sound and device alerts are optional and only work while the app is open. Your device or browser controls notification permission.', 'cd-settings-note');
  const unavailable = node('p', 'Chat preferences unlock when your account has access to private chat.', 'cd-settings-note');
  const guide = node('details',null,'cd-notification-guide');
  const guideTitle = node('summary','Notification settings guide');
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
  alerts.append(node('h3','Notifications'),chatControls,chatHelp,unavailable,guide);
  const location = node('section', null, 'cd-settings-group');
  let locationHelp, locationButton;
  if (hasLocation) {
    locationHelp = node('p','Your location is optional. Sharing only works while you are on duty. If location access was denied, change it in your phone or browser settings.', 'cd-settings-note');
    locationButton = node('button','Open Ride', 'cd-settings-action');
    locationButton.hidden = true;
    location.append(node('h3','Location'),locationHelp,locationButton);
  }
  dialog.append(header, appearance, alerts);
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
