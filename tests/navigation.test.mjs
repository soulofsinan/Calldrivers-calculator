import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const code = await readFile(new URL('../navigation.js', import.meta.url), 'utf8');
const { driverNavigation } = await import('data:text/javascript,' + encodeURIComponent(code));
function fixture() {
  let focused;
  const dom = new Map();
  const changes = [];
  function node(id) {
    if (!dom.has(id)) {
      const attributes = {}, events = {};
      dom.set(id, { id, attributes, events,
        setAttribute(k, v) { attributes[k] = v; },
        removeAttribute(k) { delete attributes[k]; },
        addEventListener(k, v) { events[k] = v; },
        focus() { focused = id; },
        append(el) { el.parent = id; },
        insertBefore(el, sibling) { el.parent = id; assert.equal(sibling.id, 'accountHome'); },
      });
    }
    return dom.get(id);
  }
  node('sessionUI').nextElementSibling = node('accountHome');
  node('main').classList = { toggle() {} };
  node('workspace').ownerDocument = { getElementById: node, querySelector: node };
  const nav = driverNavigation(node('workspace'), (...args) => changes.push(args));
  return { node, nav, changes, focus: () => focused };
}

test('approved workspaces start at Calculator; chat selection and exit are signalled once', () => {
  const { node, nav, changes } = fixture();
  nav.show('approved');
  assert.equal(nav.current, 'finance');
  assert.equal(node('driverTabs').hidden, false);
  assert.equal(node('panel-chat').hidden, true);
  node('tab-chat').events.click();
  assert.equal(node('tab-chat').attributes['aria-selected'], 'true');
  assert.equal(node('tab-finance').tabIndex, -1);
  assert.equal(node('panel-chat').hidden, false);
  nav.show('approved');
  assert.equal(nav.current, 'chat', 'a profile snapshot does not navigate away');
  node('tab-ride').events.click();
  assert.deepEqual(changes, [['finance', undefined], ['chat', 'finance'], ['ride', 'chat']]);
});

test('pending drivers see only Profile, and account controls return on close', () => {
  const { node, nav } = fixture();
  nav.show('approved');
  nav.show('pending');
  assert.equal(node('driverTabs').hidden, true);
  assert.equal(node('panel-profile').hidden, false);
  assert.equal(node('panel-profile').attributes.role, undefined);
  assert.equal(node('panel-ride').hidden, true);
  assert.equal(node('panel-finance').hidden, true);
  assert.equal(node('sessionUI').parent, 'profileSession');
  node('tab-chat').events.click();
  assert.equal(nav.current, 'profile');
  nav.show('off');
  assert.equal(node('workspace').hidden, true);
  assert.equal(node('sessionUI').parent, 'account');
});

test('horizontal arrows wrap and focus without activating; Home and End move to edges', () => {
  const { node, nav, focus } = fixture();
  nav.show('approved');
  function key(tab, key) {
    let prevented = false;
    node('tab-' + tab).events.keydown({ key, preventDefault() { prevented = true; } });
    assert.ok(prevented);
  }
  key('profile', 'ArrowLeft');
  assert.equal(focus(), 'tab-ride');
  key('ride', 'ArrowRight');
  assert.equal(focus(), 'tab-profile');
  key('profile', 'End');
  assert.equal(focus(), 'tab-ride');
  key('ride', 'Home');
  assert.equal(focus(), 'tab-profile');
  assert.equal(nav.current, 'finance');
});
