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
      if(icon.type==='image/svg+xml'){assert.match(readFileSync(new URL(icon.src,app),'utf8'),/<svg/);continue;}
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
    assert.ok(seen.has(new URL('firebase.js?v=3.3.11', root).href));
  });
}
test('three install identities and home screen icons are distinct; public calculator has no Firebase import',()=>{
  const identities=new Set(), icons=new Set();
  for(const dir of ['', 'admin/', 'web/']){
    const app=new URL(dir,root);
    const manifest=JSON.parse(readFileSync(new URL('manifest.webmanifest',app),'utf8'));
    for(const prop of ['id','start_url','scope'])assert.equal(new URL(manifest[prop],app).href,app.href);
    identities.add(new URL(manifest.id,app).href);
    const html=readFileSync(new URL('index.html',app),'utf8');
    const touch=html.match(/rel="apple-touch-icon"[^>]+href="([^"]+)"/)[1];
    const png=readFileSync(new URL(touch,app));
    assert.equal(png.readUInt32BE(16),512);
    icons.add(png.toString('base64'));
    for (const icon of manifest.icons){
      if(icon.type==='image/svg+xml'){assert.match(readFileSync(new URL(icon.src,app),'utf8'),/<svg/);continue;}
      const png=readFileSync(new URL(icon.src,app));
      assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),icon.sizes);
    }
  }
  assert.equal(identities.size,3);assert.equal(icons.size,3);
  const app=readFileSync(new URL('web/app.js',root),'utf8');
  const html=readFileSync(new URL('web/index.html',root),'utf8');
  assert.doesNotMatch(app+html,/firebase|wa\.me|whatsapp/i);
  assert.match(readFileSync(new URL('sw.js',root),'utf8'),/root\.pathname \+ 'web\/'/);
});

test('all three apps advertise one unique release and use matching static cache keys',()=>{
  const version=readFileSync(new URL('index.html',root),'utf8').match(/class="version-footer">v(\d+\.\d+\.\d+)/)?.[1];
  assert.ok(version);
  const seen=new Set();
  function check(url){
    if(url.protocol!=='file:'||seen.has(url.href))return;
    if(!url.href.startsWith(root.href))return;
    seen.add(url.href);
    if(url.searchParams.has('v'))assert.equal(url.searchParams.get('v'),version,url.href);
    if(!/\.(html|js|css|webmanifest)$/.test(url.pathname))return;
    const text=readFileSync(url,'utf8');
    for(const [,rel] of text.matchAll(/["']([^"'\s]+\?v=[\d.]+)["']/g)){
      if(rel.startsWith('.')||/^[\w-]+\./.test(rel))check(new URL(rel,url));
    }
  }
  for(const dir of ['', 'admin/', 'web/']){
    const app=new URL(dir,root),html=readFileSync(new URL('index.html',app),'utf8');
    assert.ok(html.includes('v'+version),dir);
    check(new URL('index.html',app));
    check(new URL('manifest.webmanifest',app));
    check(new URL('sw.js',app));
  }
  assert.ok(readFileSync(new URL('web/sw.js',root),'utf8').includes("'cd-public-calculator-"+version+"'"));
});
