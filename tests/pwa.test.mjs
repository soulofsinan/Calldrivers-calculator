import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
for (const [path, name] of [
  ['', 'CD Drivers'],
  ['admin/', 'CD Admin'],
]) {
  test(name + ' manifest, icons, worker and dependencies', () => {
    const app = new URL(path, root);
    const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', app), 'utf8'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.short_name, name);
    for (const key of ['id', 'scope', 'start_url'])
      assert.equal(new URL(manifest[key], app).href, app.href);
    for (const icon of manifest.icons) {
      const png = readFileSync(new URL(icon.src, app));
      assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
    }
    const seen = new Set();
    function check(url) {
      if (seen.has(url.href) || url.protocol !== 'file:') return;
      seen.add(url.href);
      assert.ok(url.href.startsWith(root.href));
      const text = readFileSync(url, 'utf8');
      if (!/\.(js|html)$/.test(url.pathname)) return;
      for (const [, file] of text.matchAll(
        /(?:src=|href=|from\s+|import\s*\(?\s*)["']([a-zA-Z0-9.][^"' ]*)["']/g,
      ))
        check(new URL(file, url));
    }
    check(new URL('index.html', app));
    check(new URL('sw.js', app));
    assert.ok(seen.has(new URL('firebase.js?v=2.3.0', root).href));
  });
}
