// node test/integration/run.js — downloads a throwaway VS Code and runs suite.js inside it.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { runTests } = require('@vscode/test-electron');

(async () => {
  const root = path.resolve(__dirname, '../..');
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'emlconv-ws-'));
  fs.copyFileSync(path.join(root, 'test/fixtures/sample.eml'), path.join(ws, 'sample.eml'));
  fs.mkdirSync(path.join(ws, '.vscode'));
  fs.writeFileSync(path.join(ws, '.vscode/settings.json'), JSON.stringify({ 'emlconv.afterConvert': 'nothing' }));
  try {
    await runTests({
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, process.env.EMLCONV_SHOT ? 'shot.js' : 'suite.js'),
      launchArgs: [ws, '--disable-extensions', '--locale=ko'],
    });
  } catch (e) {
    console.error('integration tests failed', e);
    process.exit(1);
  }
})();
