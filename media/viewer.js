// Webview script: buttons -> extension messages; links inside the (script-less) mail iframe open outside.
(function () {
  const vscode = acquireVsCodeApi();
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-cmd],[data-att]');
    if (!el) return;
    e.preventDefault();
    if (el.dataset.att !== undefined) vscode.postMessage({ type: 'attachment', index: Number(el.dataset.att) });
    else vscode.postMessage({ type: el.dataset.cmd });
  });
  const frame = document.getElementById('mail');
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (href && !href.startsWith('#')) vscode.postMessage({ type: 'link', href: a.href });
    });
  });
})();
