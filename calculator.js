import { money, total } from './model.js?v=3.3.12';
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id),
    input = $('amount'),
    link = $('wa1');
  let saved = [];
  const plain = (p) => (p / 100).toFixed(p % 100 ? 2 : 0);
  function parse() {
    const t = input.value.trim();
    if (!t) return { values: [], bad: [] };
    const values = [],
      bad = [];
    for (const s of t.split(/[+\s,]+/).filter(Boolean)) {
      const p = Math.round(Number(s) * 100);
      if (/^\d+(\.\d{1,2})?$/.test(s) && Number.isSafeInteger(p) && p >= 5000 && p <= 100000000000)
        values.push(p);
      else bad.push(s);
    }
    if (!values.length && !bad.length) bad.push(t);
    return { values, bad };
  }
  function render() {
    const draft = parse(),
      v = saved.concat(draft.values),
      valid = v.length > 0 && v.length <= 20 && !draft.bad.length;
    const gross = v.reduce((a, b) => a + b, 0),
      ded = v.length * 5000,
      net = gross - ded,
      final = total(v);
    $('error').textContent = draft.bad.length
      ? 'Enter valid amounts of ₹50 or more.'
      : v.length > 20
        ? 'Maximum 20 amounts per submission.'
        : '';
    const result = $('result'),
      next = draft.bad.length ? '—' : money(final);
    if (result.textContent !== next) {
      result.textContent = next;
      result.classList.remove('changed');
      void result.offsetWidth;
      result.classList.add('changed');
    }
    $('gross').textContent = money(gross);
    $('ded').textContent = '−' + money(ded);
    $('sub').textContent =
      '₹50 deducted per amount' +
      (v.length ? ' · ' + v.length + (v.length === 1 ? ' entry' : ' entries') : '') +
      (draft.values.length && !draft.bad.length ? ' · includes current entry' : '');
    $('steps').textContent = draft.bad.length
      ? 'Correct the current entry to continue.'
      : !v.length
        ? 'Enter an amount to begin.'
        : v.map((p, i) => i + 1 + '. ' + money(p) + ' − ₹50 = ' + money(p - 5000)).join('\n') +
          '\n\nTotal entered = ' +
          v.map(money).join(' + ') +
          ' = ' +
          money(gross) +
          '\nDeduction = ' +
          v.length +
          ' × ₹50 = ' +
          money(ded) +
          '\nNet = ' +
          money(gross) +
          ' − ' +
          money(ded) +
          ' = ' +
          money(net) +
          '\n\n' +
          money(net) +
          ' × 13 ÷ 100 = ' +
          money(final);
    const summary =
      '(' + v.map(plain).join(' + ') + ' − ' + plain(ded) + ') × 13%\n*TOTAL = ' + money(final) + '*';
    link.setAttribute('aria-disabled', String(!valid));
    link.tabIndex = valid ? 0 : -1;
    link.removeAttribute('href');
    window.cdDraft = valid ? { amounts: v.slice(), summary, final } : null;
    window.dispatchEvent(new Event('cd-draft-change'));
  }
  function renderChips() {
    const el = $('entries');
    el.replaceChildren();
    saved.forEach((p, i) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const text = document.createElement('span');
      text.textContent = money(p);
      const name = document.createElement('strong');
      name.textContent = 'Trip ' + (i + 1);
      chip.append(name);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove ' + money(p) + ' entry ' + (i + 1));
      remove.addEventListener('click', () => {
        saved.splice(i, 1);
        renderChips();
        render();
      });
      chip.append(text, remove);
      el.append(chip);
    });
  }
  function commit() {
    const draft = parse();
    if (draft.bad.length || saved.length + draft.values.length > 20) {
      render();
      return false;
    }
    if (draft.values.length) {
      saved.push(...draft.values);
      input.value = '';
      renderChips();
    }
    render();
    return true;
  }
  $('entryForm').addEventListener('submit', (e) => {
    e.preventDefault();
    commit();
    input.focus();
  });
  input.addEventListener('input', render);
  $('reset').addEventListener('click', () => {
    saved = [];
    input.value = '';
    renderChips();
    render();
  });
  link.addEventListener('click', (e) => {
    if (link.getAttribute('aria-disabled') === 'true') e.preventDefault();
  });
  render();
  window.cdReset = () => $('reset').click();
})();
