const vscode = require('vscode');
const assert = require('assert');
const path = require('path');
const fs = require('fs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

exports.run = async function () {
  const ws = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const eml = vscode.Uri.file(path.join(ws, 'sample.eml'));
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(`PASS ${name}`);
    } catch (e) {
      results.push(`FAIL ${name}: ${e.message}`);
    }
  };

  await check('extension activates and registers commands', async () => {
    await vscode.commands.executeCommand('vscode.open', eml);
    const cmds = await vscode.commands.getCommands(true);
    for (const c of ['emlconv.toHtml', 'emlconv.toEml', 'emlconv.convert', 'emlconv.openViewer']) assert.ok(cmds.includes(c), c);
  });

  await check('.eml opens in the mail viewer by default', async () => {
    const ok = await waitFor(() => vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputCustom);
    assert.ok(ok, 'active tab is a custom editor');
    assert.strictEqual(vscode.window.tabGroups.activeTabGroup.activeTab.input.viewType, 'emlconv.viewer');
  });

  await check('EML → HTML writes sample.html', async () => {
    await vscode.commands.executeCommand('emlconv.toHtml', eml);
    const p = path.join(ws, 'sample.html');
    assert.ok(await waitFor(() => fs.existsSync(p)), 'sample.html exists');
    const html = fs.readFileSync(p, 'utf8');
    assert.match(html, /x-eml-headers/);
    assert.match(html, /data:image\/png;base64/);
  });

  await check('HTML → EML writes back, headers intact', async () => {
    fs.renameSync(path.join(ws, 'sample.eml'), path.join(ws, 'orig.eml'));
    await vscode.commands.executeCommand('emlconv.toEml', vscode.Uri.file(path.join(ws, 'sample.html')));
    const p = path.join(ws, 'sample.eml');
    assert.ok(await waitFor(() => fs.existsSync(p)), 'sample.eml exists');
    const out = fs.readFileSync(p, 'latin1');
    assert.match(out, /X-Custom: keep me/);
    assert.match(out, /Message-ID: <fixture-1@example.com>/);
    assert.match(out, /multipart\/alternative/);
  });

  await check('open as text, then the "Open in Mail Viewer" command', async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(path.join(ws, 'orig.eml')), 'default');
    assert.ok(await waitFor(() => vscode.window.activeTextEditor), 'text editor open');
    await vscode.commands.executeCommand('emlconv.openViewer');
    assert.ok(await waitFor(() => vscode.window.tabGroups.activeTabGroup.activeTab?.input?.viewType === 'emlconv.viewer'));
  });

  console.log('\n' + results.join('\n') + '\n');
  if (results.some((r) => r.startsWith('FAIL'))) throw new Error('some checks failed');
};
