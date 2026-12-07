// .eml <-> .html conversion, no VS Code dependency (unit-testable in plain Node).
//
// eml -> html: HTML body (or plain text in <pre>), cid: images inlined as data: URIs,
//   every original header kept byte-for-byte (base64) in <meta name="x-eml-headers">,
//   plus a small visible From/To/Subject/Date box. The box and meta sit between
//   <!--emlconv:begin--> / <!--emlconv:end--> markers.
// html -> eml: markers removed, headers restored from the meta (or minimal ones made up),
//   data: images turned back into inline cid: parts, plain-text alternative added.
//
// The format matches the earlier Python emlconv, so files made by either convert back.
'use strict';
const PostalMime = require('postal-mime');
const crypto = require('crypto');

const META = 'x-eml-headers';
const BEGIN = '<!--emlconv:begin-->';
const END = '<!--emlconv:end-->';
const MIME_HEADERS = new Set(['content-type', 'content-transfer-encoding', 'mime-version']);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmtAddr(a) {
  if (!a) return '';
  if (Array.isArray(a)) return a.map(fmtAddr).filter(Boolean).join(', ');
  if (a.group) return `${a.name}: ${fmtAddr(a.group)};`;
  return a.name ? `${a.name} <${a.address}>` : a.address || '';
}

/** Raw header block of a message (bytes before the first blank line). */
function rawHeaderBlock(buf) {
  const crlf = buf.indexOf('\r\n\r\n');
  const lf = buf.indexOf('\n\n');
  const cut = [crlf, lf].filter((i) => i >= 0);
  return cut.length ? buf.subarray(0, Math.min(...cut)) : buf;
}

const cidKey = (cid) => String(cid || '').trim().replace(/^<|>$/g, '');

/** Parsed message plus what the viewer and converter need. */
async function parseEml(buf) {
  const email = await PostalMime.parse(buf, { attachmentEncoding: 'arraybuffer' });
  let html = email.html;
  if (!html) {
    html = `<pre style="white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace">${esc(email.text || '')}</pre>`;
  }
  for (const att of email.attachments) {
    const cid = cidKey(att.contentId);
    if (!cid || !/^image\//i.test(att.mimeType || '')) continue;
    const uri = `data:${att.mimeType.split(';')[0].trim()};base64,${Buffer.from(att.content).toString('base64')}`;
    html = html.split(`cid:${cid}`).join(uri);
    att._inlined = html.includes(uri);
  }
  const headerValue = (k) => email.headers.find((h) => h.key === k)?.value;
  return {
    email,
    bodyHtml: html,
    subject: email.subject || '',
    from: fmtAddr(email.from),
    to: fmtAddr(email.to),
    cc: fmtAddr(email.cc),
    date: headerValue('date') || '',
    dateIso: email.date || '',
    attachments: email.attachments
      .map((a, i) => ({ index: i, filename: a.filename, mimeType: a.mimeType, size: a.content.byteLength, inline: !!a._inlined }))
      .filter((a) => !a.inline),
    rawHeaders: rawHeaderBlock(buf),
  };
}

async function emlToHtml(buf) {
  const m = await parseEml(buf);
  const meta = `<meta name="${META}" content="${m.rawHeaders.toString('base64')}">`;
  const box =
    `${BEGIN}${meta}<div style="font:13px -apple-system,sans-serif;color:#444;` +
    `border-bottom:1px solid #ddd;padding:8px 12px;margin-bottom:8px">` +
    `<b>${esc(m.subject)}</b><br>From: ${esc(m.from)}<br>To: ${esc(m.to)}<br>` +
    `Date: ${esc(m.date)}</div>${END}`;
  let html = m.bodyHtml;
  const body = html.match(/<body[^>]*>/i);
  html = body ? html.slice(0, body.index + body[0].length) + box + html.slice(body.index + body[0].length) : box + html;
  if (!/<meta[^>]+charset/i.test(html)) html = '<meta charset="utf-8">' + html;
  return html;
}

function htmlToText(html) {
  let t = html.replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, '');
  t = t.replace(/<br\s*\/?>|<\/(p|div|tr|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, '');
  t = t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (s, e) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : s;
    }
    return named[e.toLowerCase()] ?? s;
  });
  t = t.replace(/[ \t ]+/g, ' ').replace(/\n\s*\n+/g, '\n\n');
  return t.trim() + '\n';
}

/** Keep original header lines (folding intact), drop the MIME ones, CRLF-ended. */
function keepHeaders(raw) {
  const groups = [];
  for (const ln of raw.toString('latin1').split(/\r?\n/)) {
    if (/^[ \t]/.test(ln) && groups.length) groups[groups.length - 1].push(ln);
    else if (ln) groups.push([ln]);
  }
  const keep = groups.filter((g) => !MIME_HEADERS.has(g[0].split(':', 1)[0].trim().toLowerCase()));
  return Buffer.from(keep.map((g) => g.join('\r\n') + '\r\n').join(''), 'latin1');
}

const b64Lines = (buf) => buf.toString('base64').replace(/.{1,76}/g, '$&\r\n');
const boundary = () => '=_emlconv_' + crypto.randomBytes(12).toString('hex');
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);

function htmlToEml(html) {
  let raw = null;
  const m = html.match(new RegExp(`<meta name="${META}" content="([^"]+)">`));
  if (m) raw = Buffer.from(m[1], 'base64');
  html = html.split(BEGIN).map((s, i) => (i ? s.slice(s.indexOf(END) + END.length) : s)).join('');

  const images = [];
  html = html.replace(/data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)/g, (_, type, b64) => {
    const cid = crypto.randomBytes(16).toString('hex') + '@emlconv';
    images.push({ cid, type, data: Buffer.from(b64.replace(/\s+/g, ''), 'base64') });
    return `cid:${cid}`;
  });

  let head = '';
  if (raw) head = keepHeaders(raw).toString('latin1');
  else {
    const t = html.match(/<title>([\s\S]*?)<\/title>/i);
    const subject = t ? htmlToText(t[1]).trim() : '(no subject)';
    head =
      `Subject: ${encWord(subject)}\r\nDate: ${new Date().toUTCString().replace('GMT', '+0000')}\r\n` +
      `Message-ID: <${crypto.randomBytes(12).toString('hex')}@emlconv>\r\n`;
  }

  const textPart = `Content-Type: text/plain; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64Lines(Buffer.from(htmlToText(html)))}`;
  let htmlPart = `Content-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64Lines(Buffer.from(html))}`;
  if (images.length) {
    const rb = boundary();
    htmlPart =
      `Content-Type: multipart/related; boundary="${rb}"\r\n\r\n--${rb}\r\n${htmlPart}` +
      images
        .map(
          (im) =>
            `--${rb}\r\nContent-Type: ${im.type}\r\nContent-Transfer-Encoding: base64\r\n` +
            `Content-ID: <${im.cid}>\r\nContent-Disposition: inline\r\n\r\n${b64Lines(im.data)}`,
        )
        .join('') +
      `--${rb}--\r\n`;
  }
  const ab = boundary();
  const body =
    `MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${ab}"\r\n\r\n` +
    `--${ab}\r\n${textPart}--${ab}\r\n${htmlPart}--${ab}--\r\n`;
  return Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from(body, 'latin1')]);
}

module.exports = { parseEml, emlToHtml, htmlToEml, htmlToText, BEGIN, END, META };
