'use strict';
const vscode = require('vscode');
const path = require('path');
const crypto = require('crypto');
const { parseEml, emlToHtml, htmlToEml } = require('./convert');

const VIEW_TYPE = 'emlconv.viewer';
const t = vscode.l10n.t;
const isEml = (p) => /\.eml$/i.test(p);
const isHtml = (p) => /\.html?$/i.test(p);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** File from an explorer/editor-title click, else the active editor or tab. */
function pickUri(arg) {
  if (arg instanceof vscode.Uri) return arg;
  const ed = vscode.window.activeTextEditor;
  if (ed) return ed.document.uri;
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input && input.uri instanceof vscode.Uri ? input.uri : undefined;
}

async function readBytes(uri) {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open && open.isDirty) await open.save();
  return Buffer.from(await vscode.workspace.fs.readFile(uri));
}

async function exists(uri) {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** Where to write the result: next to the source, asking before overwriting. */
async function targetFor(src, ext) {
  const dst = vscode.Uri.joinPath(src, '..', path.basename(src.path).replace(/\.[^.]+$/, ext));
  if (!(await exists(dst))) return dst;
  const overwrite = t('Overwrite');
  const saveAs = t('Save As…');
  const pick = await vscode.window.showWarningMessage(t('{0} already exists. Overwrite it?', path.basename(dst.path)), { modal: true }, overwrite, saveAs);
  if (pick === overwrite) return dst;
  if (pick === saveAs) {
    return vscode.window.showSaveDialog({ defaultUri: dst, filters: ext === '.html' ? { HTML: ['html'] } : { EML: ['eml'] } });
  }
  return undefined;
}

async function afterConvert(dst, toHtml) {
  const cfg = vscode.workspace.getConfiguration('emlconv').get('afterConvert');
  const name = path.basename(dst.path);
  let action = cfg;
  if (cfg === 'ask') {
    const open = t('Open');
    const browser = t('Open in Browser');
    const items = toHtml ? [browser, open] : [open];
    const pick = await vscode.window.showInformationMessage(t('Saved {0}', name), ...items);
    action = pick === browser ? 'openExternal' : pick === open ? 'open' : 'nothing';
  }
  if (action === 'openExternal' && toHtml) vscode.env.openExternal(dst);
  else if (action === 'open' || action === 'openExternal') vscode.commands.executeCommand('vscode.open', dst);
}

async function convert(arg, want) {
  const uri = pickUri(arg);
  if (!uri) {
    vscode.window.showWarningMessage(t('Select an .eml or .html file to convert.'));
    return;
  }
  const toHtml = want ? want === 'html' : isEml(uri.path);
  if (toHtml ? !isEml(uri.path) : !isHtml(uri.path)) {
    vscode.window.showWarningMessage(t('{0} is not an {1} file.', path.basename(uri.path), toHtml ? '.eml' : '.html'));
    return;
  }
  try {
    const src = await readBytes(uri);
    const out = toHtml ? Buffer.from(await emlToHtml(src), 'utf8') : htmlToEml(src.toString('utf8'));
    const dst = await targetFor(uri, toHtml ? '.html' : '.eml');
    if (!dst) return;
    await vscode.workspace.fs.writeFile(dst, out);
    afterConvert(dst, toHtml);
  } catch (e) {
    vscode.window.showErrorMessage(t('Conversion failed: {0}', e.message));
  }
}

// ---------- viewer ----------

class EmlViewer {
  constructor(ctx) {
    this.ctx = ctx;
  }

  openCustomDocument(uri) {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor(doc, panel) {
    const showRemote = () => vscode.workspace.getConfiguration('emlconv').get('loadRemoteImages');
    const state = { remote: showRemote(), parsed: null };
    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'media')] };

    const render = async () => {
      try {
        state.parsed = await parseEml(await readBytes(doc.uri));
        panel.webview.html = this.html(panel.webview, state.parsed, state.remote);
      } catch (e) {
        panel.webview.html = `<body style="padding:16px;font-family:var(--vscode-font-family)">${esc(t('Could not read this mail: {0}', e.message))}</body>`;
      }
    };
    await render();

    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(doc.uri, '..'), path.basename(doc.uri.path)));
    watcher.onDidChange(render);
    panel.onDidDispose(() => watcher.dispose());

    panel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'toHtml':
          return convert(doc.uri, 'html');
        case 'source':
          return vscode.commands.executeCommand('vscode.openWith', doc.uri, 'default');
        case 'remote':
          state.remote = !state.remote;
          return render();
        case 'link':
          if (/^(https?|mailto):/i.test(msg.href)) vscode.env.openExternal(vscode.Uri.parse(msg.href));
          return;
        case 'attachment': {
          const att = state.parsed?.email.attachments[msg.index];
          if (!att) return;
          const safe = (att.filename || `attachment-${msg.index}`).replace(/[\\/:*?"<>|\x00-\x1f‪-‮⁦-⁩]/g, '_');
          const dst = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(doc.uri, '..', safe) });
          if (!dst) return;
          await vscode.workspace.fs.writeFile(dst, new Uint8Array(att.content));
          const reveal = t('Open');
          if ((await vscode.window.showInformationMessage(t('Saved {0}', path.basename(dst.path)), reveal)) === reveal) vscode.env.openExternal(dst);
          return;
        }
      }
    });
  }

  html(webview, m, remote) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'viewer.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'viewer.js'));
    const hasRemote = /<img[^>]+src\s*=\s*["']?https?:|url\(\s*["']?https?:/i.test(m.bodyHtml);
    const imgSrc = `data: blob: ${webview.cspSource}${remote ? ' https: http:' : ''}`;
    const csp = `default-src 'none'; img-src ${imgSrc}; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource} data:${remote ? ' https:' : ''}; script-src 'nonce-${nonce}';`;
    const row = (label, v) => (v ? `<div class="row"><span class="k">${esc(label)}</span><span class="v">${esc(v)}</span></div>` : '');
    const atts = m.attachments
      .map((a) => `<button class="chip" data-att="${a.index}" title="${esc(t('Save attachment'))}"><span class="codicon">📎</span>${esc(a.filename || t('(unnamed)'))}<small>${kb(a.size)}</small></button>`)
      .join('');
    const date = m.dateIso && !isNaN(Date.parse(m.dateIso)) ? new Date(m.dateIso).toLocaleString(vscode.env.language) : m.date;
    // The iframe inherits this page's CSP (no scripts, remote images only when allowed) and is sandboxed.
    return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${css}"></head><body>
<header>
  <div class="top">
    <h1>${esc(m.subject || t('(no subject)'))}</h1>
    <div class="actions">
      <button data-cmd="toHtml" class="primary">${esc(t('Save as HTML'))}</button>
      <button data-cmd="source">${esc(t('View Source'))}</button>
    </div>
  </div>
  ${row(t('From'), m.from)}${row(t('To'), m.to)}${row(t('Cc'), m.cc)}${row(t('Date'), date)}
  ${atts ? `<div class="atts">${atts}</div>` : ''}
  ${hasRemote ? `<div class="banner">${esc(remote ? t('Remote images are shown.') : t('Remote images are blocked to protect your privacy.'))} <a href="#" data-cmd="remote">${esc(remote ? t('Block') : t('Show images'))}</a></div>` : ''}
</header>
<iframe id="mail" sandbox="allow-same-origin" srcdoc="${esc(m.bodyHtml)}"></iframe>
<script nonce="${nonce}" src="${js}"></script>
</body></html>`;
  }
}

function activate(ctx) {
  ctx.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new EmlViewer(ctx), {
      webviewOptions: { retainContextWhenHidden: false },
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.commands.registerCommand('emlconv.toHtml', (u) => convert(u, 'html')),
    vscode.commands.registerCommand('emlconv.toEml', (u) => convert(u, 'eml')),
    vscode.commands.registerCommand('emlconv.convert', (u) => convert(u)),
    vscode.commands.registerCommand('emlconv.openViewer', (u) => {
      const uri = pickUri(u);
      if (uri) vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
    }),
  );
}

module.exports = { activate, deactivate() {} };
