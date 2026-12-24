import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizePhone,parseVCF,draftText,draftURL,MAX_CONTACTS,MAX_FILE_BYTES} from '../admin/bulk.js';
test('normalize only valid complete Indian or international numbers',()=>{
 for(const raw of ['9876543210','09876543210','+91 98765 43210','00919876543210','tel:+91-9876543210'])assert.equal(normalizePhone(raw),'+919876543210');
 assert.equal(normalizePhone('+44 (7700) 900123'),'+447700900123');
 for(const raw of ['javascript:alert(1)','123','+91 1234567890','tel:+919876543210;ext=2','++919876543210'])assert.equal(normalizePhone(raw),'');
});
test('vCard folds, chooses multiple valid numbers, decodes name as text and deduplicates',()=>{
 const result=parseVCF('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Test\\, <img>\r\n Fold\r\nitem1.TEL;TYPE=CELL:tel:+91 9876543210\r\nTEL;TYPE=WORK:+44 7700 900123\r\nTEL:9876543210\r\nTEL:foo\r\nEND:VCARD');
 assert.deepEqual(result.entries,[{name:'Test, <img>Fold',phone:'+919876543210'},{name:'Test, <img>Fold',phone:'+447700900123'}]);assert.equal(result.skipped,2);
 assert.throws(()=>parseVCF('x'.repeat(MAX_FILE_BYTES+1)));
 const many=Array.from({length:100},(_,i)=>`BEGIN:VCARD\nFN:Synthetic\nTEL:+447700900${String(i).padStart(3,'0')}\nEND:VCARD`).join('\n');
 assert.equal(parseVCF(many).entries.length,MAX_CONTACTS);assert.equal(parseVCF(many).truncated,true);
});
test('draft is encoded as plain text with optional HTTPS link and safe number',()=>{
 assert.equal(draftText('Hi & <name>','https://example.test/foo?a=b'),'Hi & <name>\nhttps://example.test/foo?a=b');
 const url=new URL(draftURL('9876543210','Hi & <name>','https://example.test/foo?a=b'));assert.equal(url.pathname,'/919876543210');assert.equal(url.searchParams.get('text'),'Hi & <name>\nhttps://example.test/foo?a=b');
 for(const raw of ['javascript:alert(1)','http://example.test','https://user:pass@example.test','https://example.test/a b'])assert.throws(()=>draftText('hello',raw));
 assert.throws(()=>draftURL('bad','foo'));assert.throws(()=>draftURL('9876543210',''));
});
