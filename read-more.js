/* Explicit opt-in for noncritical description paragraphs. No requests or app state. */
(() => {
  'use strict';
  const selector = 'p[data-read-more]';
  const limit = 125;
  const states = new WeakMap();
  const expandedKeys = new Map();
  const keyLimit = 100;
  const keyFor = target => {
    const key = target.getAttribute('data-read-more-key');
    return key && key.length <= 180 ? key : null;
  };
  function remember(key, expanded) {
    if (!key) return;
    expandedKeys.delete(key);
    if (expanded) expandedKeys.set(key, true);
    if (expandedKeys.size > keyLimit) expandedKeys.delete(expandedKeys.keys().next().value);
  }
  let sequence = 0;
  const excluded = '[role=alert], [role=status], [role=log], [aria-live], form, [contenteditable], .chat-stream';
  const usable = target =>
    target.matches(selector) && !target.closest(excluded) &&
    !target.querySelector('button,input,select,textarea,summary,[contenteditable]');

  function previewText(text) {
    const chars = Array.from(text);
    if (chars.length <= limit) return '';
    const start = chars.slice(0, limit).join('');
    const wordEnd = start.lastIndexOf(' ');
    return (wordEnd > limit * 0.65 ? start.slice(0, wordEnd) : start).trimEnd() + '…';
  }

  function enhance(target) {
    if (!target.isConnected) return;
    let state = states.get(target);
    const excerpt = usable(target) ? previewText(target.textContent.trim().replace(/\s+/g, ' ')) : '';
    if (!excerpt) {
      if (state) {
        target.classList.remove('cd-description-collapsed');
        state.preview.remove();
        state.button.remove();
        states.delete(target);
      }
      return;
    }
    if (!state) {
      const preview = document.createElement('p');
      preview.className = [target.className, 'cd-description-preview'].filter(Boolean).join(' ');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cd-description-toggle';
      if (!target.id) {
        let id;
        do { id = 'cd-description-' + (++sequence); } while (document.getElementById(id));
        target.id = id;
      }
      button.setAttribute('aria-controls', target.id);
      state = {preview, button, expanded: expandedKeys.has(keyFor(target))};
      state.render = () => {
        target.classList.toggle('cd-description-collapsed', !state.expanded);
        preview.hidden = state.expanded;
        button.setAttribute('aria-expanded', String(state.expanded));
        button.textContent = state.expanded ? 'Show less' : 'Show full';
      };
      button.addEventListener('click', () => {
        state.expanded = !state.expanded;
        remember(keyFor(target), state.expanded);
        state.render();
      });
      states.set(target, state);
      state.render();
    }
    if (state.preview.textContent !== excerpt) state.preview.textContent = excerpt;
    if (target.previousSibling !== state.preview) target.before(state.preview);
    if (target.nextSibling !== state.button) target.after(state.button);
  }

  function start() {
    document.querySelectorAll(selector).forEach(enhance);
    new MutationObserver(records => {
      const work = new Set();
      const consider = element => {
        if (element.nodeType !== 1) return;
        if (element.matches(selector)) work.add(element);
        element.querySelectorAll(selector).forEach(el => work.add(el));
      };
      for (const record of records) {
        const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const existing = element?.closest(selector);
        if (existing) work.add(existing);
        if (record.type === 'attributes' && states.has(element)) work.add(element);
        record.addedNodes.forEach(consider);
        record.removedNodes.forEach(node => {
          if (node.nodeType !== 1) return;
          if (states.has(node)) work.add(node);
          node.querySelectorAll(selector).forEach(el => { if (states.has(el)) work.add(el); });
        });
      }
      work.forEach(target => {
        if (target.isConnected) enhance(target);
        else {
          const state = states.get(target);
          state?.preview.remove();
          state?.button.remove();
        }
      });
    }).observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['data-read-more'],
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
  else start();
})();
