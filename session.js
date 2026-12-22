import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  reload,
} from './firebase.js?v=3.0.0';

export const $ = (id) => document.getElementById(id);
export const show = (id, yes) => ($(id).hidden = !yes);
export const message = (text) => ($('accountError').textContent = text);
export function element(tag, text, cls = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
export function card(title, ...lines) {
  const el = element('div', '', 'record');
  el.append(element('strong', title), ...lines.map((l) => element('p', l, 'small')));
  return el;
}
export async function attempt(button, fn) {
  button.disabled = true;
  message('');
  try {
    await fn();
  } catch (e) {
    message(e.code || e.message);
  } finally {
    button.disabled = false;
  }
}
export function action(parent, label, fn) {
  const b = element('button', label);
  b.onclick = () => attempt(b, fn);
  parent.append(b);
}
export function setup(auth, { register, resolveEmail, open, close, beforeLogout, themeKey, displaySessionName }) {
  const root = document.documentElement,
    theme = $('theme');
  function applyTheme(mode) {
    root.dataset.theme = mode;
    const dark = mode === 'dark';
    if (theme?.getAttribute('role') === 'switch') theme.setAttribute('aria-checked', String(dark));
    else {
      theme?.setAttribute('aria-pressed', String(dark));
      theme?.setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
    }
    $('themeColor').content = dark ? '#111315' : '#fffdf7';
    try {
      localStorage.setItem(themeKey, mode);
    } catch {}
  }
  applyTheme(root.dataset.theme || 'dark');
  if (theme) theme.onclick = () => applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  if ('serviceWorker' in navigator)
    navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .catch(() => message('Unable to install. Reload to retry.'));
  let creating = false;
  function render(user) {
    close();
    show('boot', false);
    show('authUI', !user);
    show('sessionUI', !!user);
    if (!user) {
      $('sessionName').textContent = '';
      return;
    }
    $('sessionName').textContent = displaySessionName?.(user) ?? user.email;
    show('verifyAgain', !user.emailVerified);
    show('refreshAccount', true);
    $('accountState').textContent = user.emailVerified
      ? 'Checking account…'
      : 'Check your email to verify your address, then refresh here.';
    if (user.emailVerified) open(user);
  }
  onAuthStateChanged(auth, (user) => {
    if (!creating) render(user);
  });
  $('authForm').onsubmit = (e) => {
    e.preventDefault();
    attempt($('authSubmit'), async () => {
      const email = $('email').value.trim(),
        pw = $('password').value;
      $('password').value = '';
      if (!register || $('email').type !== 'email')
        return signInWithEmailAndPassword(auth, resolveEmail ? resolveEmail(email) : email, pw);
      creating = true;
      try {
        await register(email, pw);
      } finally {
        creating = false;
        render(auth.currentUser);
      }
    });
  };
  $('forgot').onclick = () =>
    attempt($('forgot'), async () => {
      if (!$('email').reportValidity()) return;
      const id = $('email').value.trim();
      await sendPasswordResetEmail(auth, resolveEmail ? resolveEmail(id) : id);
      message('If the email is registered, check its inbox for a reset link.');
    });
  $('verifyAgain').onclick = () =>
    attempt($('verifyAgain'), async () => {
      await sendEmailVerification(auth.currentUser);
      message('Verification email requested.');
    });
  $('refreshAccount').onclick = () =>
    attempt($('refreshAccount'), async () => {
      const user = auth.currentUser;
      await reload(user);
      await user.getIdToken(true);
      if (user === auth.currentUser) render(user);
    });
  // Refresh the ID token on return from the email link, even on mobile.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && auth.currentUser && !auth.currentUser.emailVerified && !creating)
      $('refreshAccount').click();
  });
  $('logout').onclick = () =>
    attempt($('logout'), async () => {
      await beforeLogout?.();
      await signOut(auth);
      location.replace('./');
    });
}
