import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  reload,
} from './firebase.js?v=3.2.4';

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
    const authErrors={'auth/invalid-credential':'Email/username or password is incorrect.','auth/wrong-password':'Email/username or password is incorrect.','auth/user-not-found':'Email/username or password is incorrect.','auth/network-request-failed':'Connection unavailable. Reconnect and try again.','auth/too-many-requests':'Too many attempts. Wait before trying again.','auth/email-already-in-use':'This email already has an account. Sign in or reset your password.'};
    message(authErrors[e.code]||(e.code ? 'Could not complete this action. Check your access and connection.' : e.message)||'Something went wrong. Try again.');
  } finally {
    button.disabled = false;
  }
}
export function action(parent, label, fn) {
  const b = element('button', label);
  b.onclick = () => attempt(b, fn);
  parent.append(b);
}
export function setup(auth, { register, resolveEmail, open, close, beforeLogout, themeKey, displaySessionName, openGuest }) {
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
    $('themeColor').content = dark ? '#090c10' : '#ffffff';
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
    $('password').value = '';
    if (user.emailVerified) open(user);
    else if (openGuest) openGuest(user);
  }
  onAuthStateChanged(auth, (user) => {
    if (!creating) render(user);
  });
  $('authForm').onsubmit = (e) => {
    e.preventDefault();
    attempt($('authSubmit'), async () => {
      const email = $('email').value.trim(),
        pw = $('password').value;
      if (!register || $('email').type !== 'email') {
        await signInWithEmailAndPassword(auth, resolveEmail ? resolveEmail(email) : email, pw);
        $('password').value = '';
        return;
      }
      creating = true;
      try {
        await register(email, pw);
        $('password').value = '';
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
      if (user === auth.currentUser) {
        if(openGuest&&!user.emailVerified) { if(!$('verifyAgain').hidden)message('Email not verified yet. Open the link in your inbox, then return.'); }
        else render(user);
      }
    });
  // Refresh the ID token on return from the email link, even on mobile.
  const refreshVerification = () => {
    if (!document.hidden && auth.currentUser && !auth.currentUser.emailVerified && !creating && !$('refreshAccount').disabled)
      $('refreshAccount').click();
  };
  document.addEventListener('visibilitychange',refreshVerification);
  window.addEventListener('pageshow',refreshVerification);
  window.addEventListener('focus',refreshVerification);
  $('logout').onclick = () =>
    attempt($('logout'), async () => {
      try { await Promise.race([Promise.resolve(beforeLogout?.()), new Promise(resolve=>setTimeout(resolve,3000))]); } catch { /* Local sign-out must not depend on network cleanup. */ }
      await signOut(auth);
      location.replace('./');
    });
}
