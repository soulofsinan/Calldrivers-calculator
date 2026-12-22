const pages = ['profile', 'finance', 'chat', 'ride'];

export function driverNavigation(workspace, onChange) {
  const lookup = (id) => workspace.ownerDocument.getElementById(id);
  const shell = workspace.ownerDocument.querySelector('main');
  const nav = lookup('driverTabs');
  const account = lookup('account');
  const session = lookup('sessionUI');
  const accountHome = session.nextElementSibling;
  const profileSession = lookup('profileSession');
  const pairs = pages.map((name) => ({
    name, button: lookup('tab-' + name), panel: lookup('panel-' + name),
  }));
  let mode, current;

  function select(next) {
    const previous = current;
    current = next;
    for (const { name, button, panel } of pairs) {
      const selected = next === name;
      panel.hidden = !selected;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    if (next !== previous) onChange(next, previous);
  }

  for (const [i, { name, button }] of pairs.entries()) {
    button.addEventListener('click', () => {
      if (mode === 'approved') select(name);
    });
    button.addEventListener('keydown', (event) => {
      if (mode !== 'approved') return;
      const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? pairs.length - 1 :
        delta ? (i + delta + pairs.length) % pairs.length : -1;
      if (next < 0) return;
      event.preventDefault();
      pairs[next].button.focus();
    });
  }

  return {
    get current() { return current; },
    select(next) {
      if (mode === 'approved' && pages.includes(next)) select(next);
    },
    show(nextMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      workspace.hidden = mode === 'off';
      nav.hidden = mode !== 'approved';
      shell.classList.toggle('driver-workspace-open', mode !== 'off');
      shell.classList.toggle('driver-dock-open', mode === 'approved');
      const panel = pairs[0].panel;
      if (mode === 'pending') {
        panel.removeAttribute('role');
        panel.removeAttribute('aria-labelledby');
      } else {
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', 'tab-profile');
      }
      if (mode === 'off') account.insertBefore(session, accountHome);
      else profileSession.append(session);
      select(mode === 'approved' ? 'finance' : mode === 'pending' ? 'profile' : undefined);
    },
  };
}
