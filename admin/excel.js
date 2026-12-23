import { total, reference } from '../model.js?v=3.3.10';

// A local, uncompressed ZIP container for the fixed Office Open XML parts.
// No external spreadsheet scripts receive driver names or payment data.
function zip(files) {
  const bytes = new TextEncoder();
  const directory = [],
    parts = [];
  let offset = 0;
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  function header(length) {
    const buffer = new ArrayBuffer(length);
    const view = new DataView(buffer);
    return {
      buffer,
      u16: (i, n) => view.setUint16(i, n, true),
      u32: (i, n) => view.setUint32(i, n, true),
    };
  }
  for (const [name, xml] of Object.entries(files)) {
    const file = bytes.encode(name),
      data = bytes.encode(xml);
    let crc = -1;
    for (const b of data) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
    const local = header(30),
      central = header(46);
    local.u32(0, 0x04034b50);
    local.u16(4, 20);
    local.u16(12, 33);
    local.u32(14, ~crc);
    local.u32(18, data.length);
    local.u32(22, data.length);
    local.u16(26, file.length);
    central.u32(0, 0x02014b50);
    central.u16(4, 20);
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6);
    central.u32(42, offset);
    parts.push(local.buffer, file, data);
    directory.push(central.buffer, file);
    offset += 30 + file.length + data.length;
  }
  const end = header(22);
  end.u32(0, 0x06054b50);
  end.u16(8, directory.length / 2);
  end.u16(10, directory.length / 2);
  end.u32(
    12,
    directory.reduce((n, a) => n + a.byteLength, 0),
  );
  end.u32(16, offset);
  return new Blob([...parts, ...directory, end.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006';
const escapeXml = (value) =>
  String(value)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const styles = `<styleSheet xmlns="${main}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0.00"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFD54A"/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1B1E22"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" fontId="1" fillId="2" numFmtId="164" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
function sheet(data, widths, currency, footer = false) {
  const column = (i) => String.fromCharCode(65 + i);
  const rows = data.map((row, i) => {
    const bold = !i || (footer && i === data.length - 1);
    const cells = row.map((v, j) => {
      const numeric = typeof v === 'number';
      const style = Number(bold) + (numeric && currency.includes(j) ? 2 : 0);
      const attrs = 'r="' + column(j) + (i + 1) + '" s="' + style + '"';
      // All user-supplied text is inline text, never an Excel formula.
      return numeric
        ? '<c ' + attrs + '><v>' + v + '</v></c>'
        : '<c ' + attrs + ' t="inlineStr"><is><t>' + escapeXml(v) + '</t></is></c>';
    });
    return '<row r="' + (i + 1) + '" ht="21" customHeight="1">' + cells.join('') + '</row>';
  });
  const cols = widths
    .map(
      (w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>',
    )
    .join('');
  return `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="A1:${column(widths.length - 1)}${data.length - Number(footer)}"/></worksheet>`;
}
function ist(time) {
  return time ? new Date(time.toMillis() + 19800000).toISOString().slice(0, 19).replace('T', ' ') : '';
}
export function workbook(rows, profiles, period) {
  const summary = [
    ['Period (IST)', 'Driver', 'Username', 'Mobile', 'Count', 'Total', 'Paid', 'Pending', 'Status'],
  ];
  const detail = [
    [
      'Submitted (IST)',
      'Driver',
      'Username',
      'Mobile',
      'Entries (₹)',
      'Total',
      'Status',
      'Marked paid (IST)',
      'Reference',
    ],
  ];
  const grouped = new Map();
  let paid = 0,
    pending = 0;
  for (const r of rows) {
    const d = profiles.get(r.uid);
    const who = [d?.name || '—', d?.username || '', d?.phone || ''];
    if (!grouped.has(r.uid)) grouped.set(r.uid, { who, count: 0, paid: 0, pending: 0, paidCount: 0 });
    const group = grouped.get(r.uid);
    const amount = total(r.amounts);
    group.count++;
    const settled = r.status === 'paid';
    if (settled) {
      paid += amount;
      group.paid += amount;
      group.paidCount++;
    } else {
      pending += amount;
      group.pending += amount;
    }
    detail.push([
      ist(r.createdAt),
      ...who,
      r.amounts.map((p) => (p / 100).toFixed(2)).join(' + '),
      amount / 100,
      settled ? 'Paid' : 'Pending',
      settled ? ist(r.paidAt) || 'Not recorded' : '',
      reference(r.number),
    ]);
  }
  for (const g of grouped.values()) {
    summary.push([
      period,
      ...g.who,
      g.count,
      (g.paid + g.pending) / 100,
      g.paid / 100,
      g.pending / 100,
      g.paidCount === g.count ? 'Paid' : g.paidCount ? 'Part paid' : 'Pending',
    ]);
  }
  summary.push([
    'Total',
    '',
    '',
    '',
    rows.length,
    (paid + pending) / 100,
    paid / 100,
    pending / 100,
    '',
  ]);
  const relationships = (entries) =>
    '<Relationships xmlns="' +
    pkg +
    '/relationships">' +
    entries
      .map(
        ([type, target], i) =>
          `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${target}"/>`,
      )
      .join('') +
    '</Relationships>';
  const types = [
    ['workbook.xml', 'sheet.main'],
    ['styles.xml', 'styles'],
    ['worksheets/sheet1.xml', 'worksheet'],
    ['worksheets/sheet2.xml', 'worksheet'],
  ];
  return zip({
    '[Content_Types].xml': `<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([path, type]) => '<Override PartName="/xl/' + path + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' + type + '+xml"/>').join('')}</Types>`,
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Drivers" sheetId="1" r:id="rId1"/><sheet name="Calculations" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relationships([
      ['worksheet', 'worksheets/sheet1.xml'],
      ['worksheet', 'worksheets/sheet2.xml'],
      ['styles', 'styles.xml'],
    ]),
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet(summary, [17, 27, 25, 20, 10, 18, 18, 18, 16], [5, 6, 7], true),
    'xl/worksheets/sheet2.xml': sheet(detail, [25, 27, 25, 20, 42, 18, 16, 25, 18], [5]),
  });
}
