import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { workbook } from '../admin/excel.js';

test('Daily Excel export aggregates per driver and stores names as text', async () => {
  const time = { toMillis: () => Date.UTC(2026, 4, 1, 20, 0) };
  const records = [
    { uid: 'a', createdAt: time, amounts: [73000, 30000], status: 'paid', paidAt: time },
    { uid: 'a', createdAt: time, amounts: [5800], status: 'pending' },
    { uid: 'b', createdAt: time, amounts: [105000], status: 'paid' },
    { uid: 'c', createdAt: time, amounts: [55000], status: 'pending' },
  ];
  records.forEach((r, i) => (r.number = i + 1));
  const profiles = new Map([
    ['a', { name: 'Demo A', username: 'demo_a' }],
    ['b', { name: 'Demo B', username: 'demo_b' }],
    ['c', { name: 'Demo C', username: 'demo_c' }],
  ]);
  const book = workbook(records, profiles, '2026-05-02');
  const data = Buffer.from(await book.arrayBuffer());
  assert.equal(data.subarray(0, 2).toString(), 'PK');
  assert.ok(data.includes('CD00000001'));
  assert.ok(data.includes('Part paid'));
  assert.ok(data.includes('2026-05-02 01:30:00'));
  assert.ok(data.includes('<v>250.9</v>'));
  assert.ok(data.includes('<v>66.04</v>'));
  if (process.env.CD_DEMO_XLSX) writeFileSync(process.env.CD_DEMO_XLSX, data);
  profiles.get('a').name = '=2+2 & <formula>';
  const xml = await workbook(records, profiles, '2026-05-02').text();
  assert.match(xml, /<t>=2\+2 &amp; &lt;formula&gt;<\/t>/);
  assert.ok(!xml.includes('<f>'));
});
