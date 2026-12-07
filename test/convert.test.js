// node --test test/  (set EMLCONV_EXTRA=/path/a.eml:/path/b.eml to also round-trip private mails)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const PostalMime = require('postal-mime');
const { parseEml, emlToHtml, htmlToEml } = require('../src/convert');

const headerLines = (e) => e.headers.filter((h) => !['content-type', 'content-transfer-encoding', 'mime-version'].includes(h.key)).map((h) => `${h.key}: ${h.value}`);

async function roundTrip(file) {
  const src = fs.readFileSync(file);
  const html1 = await emlToHtml(src);
  const eml2 = htmlToEml(html1);
  const html3 = await emlToHtml(eml2);
  const [a, b] = await Promise.all([PostalMime.parse(src), PostalMime.parse(eml2)]);
  return { src, html1, eml2, html3, a, b };
}

const files = [path.join(__dirname, 'fixtures/sample.eml'), ...(process.env.EMLCONV_EXTRA || '').split(':').filter(Boolean)];
for (const f of files) {
  test(`round trip keeps headers and body: ${path.basename(f)}`, async () => {
    const r = await roundTrip(f);
    assert.deepStrictEqual(headerLines(r.b), headerLines(r.a));
    const strip = (s) => s.replace(/content="[A-Za-z0-9+/=]+"/, 'content=X');
    assert.strictEqual(strip(r.html3), strip(r.html1), 'html after a second pass matches the first');
    assert.ok(r.b.text && r.b.text.trim().length > 0, 'plain-text alternative present');
  });
}

test('sample: decoded fields, cid image inlined, pdf listed', async () => {
  const m = await parseEml(fs.readFileSync(files[0]));
  assert.strictEqual(m.subject, 'Reçu de test and a long folded subject line');
  assert.strictEqual(m.from, '한글 보낸사람 <sender@example.com>');
  assert.strictEqual(m.to, 'René <rene@example.org>, b@example.org');
  assert.match(m.bodyHtml, /<img src="data:image\/png;base64,/);
  assert.match(m.bodyHtml, /Ren&eacute;|René/);
  assert.deepStrictEqual(m.attachments.map((a) => a.filename), ['invoice.pdf']);
});

test('sample: image goes back to a cid inline part', async () => {
  const r = await roundTrip(files[0]);
  const imgs = r.b.attachments.filter((a) => a.mimeType === 'image/png');
  assert.strictEqual(imgs.length, 1);
  assert.ok(imgs[0].contentId && r.b.html.includes('cid:' + imgs[0].contentId.replace(/[<>]/g, '')));
});

test('html without meta gets minimal headers', async () => {
  const eml = htmlToEml('<html><head><title>안녕 메일</title></head><body><p>hi</p></body></html>');
  const e = await PostalMime.parse(eml);
  assert.strictEqual(e.subject, '안녕 메일');
  assert.match(e.html, /<p>hi<\/p>/);
});

test('python-made html converts back', async () => {
  const py = process.env.EMLCONV_PY_HTML;
  if (!py) return;
  const e = await PostalMime.parse(htmlToEml(fs.readFileSync(py, 'utf8')));
  assert.ok(e.subject);
});
