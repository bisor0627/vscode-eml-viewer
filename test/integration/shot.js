// Screenshot mode: node test/integration/run.js with EMLCONV_SHOT=dir and EMLCONV_SHOT_FILES=a.eml:b.eml
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function windowIdOfThisVSCode() {
  const pids = new Set();
  let pid = process.pid;
  for (let i = 0; i < 8 && pid > 1; i++) {
    pids.add(pid);
    pid = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)]).toString().trim());
  }
  const swift = `import CoreGraphics
let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in l { if let p = w["kCGWindowOwnerPID"] as? Int, let n = w["kCGWindowNumber"] as? Int, let b = w["kCGWindowBounds"] as? [String: Any], let h = b["Height"] as? Double, h > 300 { print("\\(p) \\(n)") } }`;
  const out = execFileSync('swift', ['-e', swift]).toString().trim().split('\n');
  for (const line of out) {
    const [p, n] = line.split(' ').map(Number);
    if (pids.has(p)) return n;
  }
  return null;
}

exports.run = async function () {
  const dir = process.env.EMLCONV_SHOT;
  const files = (process.env.EMLCONV_SHOT_FILES || '').split(':').filter(Boolean);
  await vscode.commands.executeCommand('workbench.action.closeSidebar');
  await vscode.commands.executeCommand('workbench.action.closePanel');
  for (const [i, f] of files.entries()) {
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(f));
    await sleep(i === 0 ? 9000 : 3500);
    const id = windowIdOfThisVSCode();
    if (!id) throw new Error('window not found');
    execFileSync('screencapture', ['-x', '-o', '-l', String(id), path.join(dir, `viewer-${i + 1}.png`)]);
  }
};
