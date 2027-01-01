// Starts Boobook on this computer and opens it in your browser. The same on Windows, Mac and Linux.
//
//   npm start                 start it (if it is not already running) and open it
//   npm stop                  stop it
//   npm run autostart         start it by itself every time you sign in to this computer
//   npm run autostart-off     stop doing that
//
// It only ever runs on this computer: the app listens on 127.0.0.1 and nothing is sent to the cloud.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.MYCHARTS_PORT) || 4780;
const url = `http://127.0.0.1:${port}/`;
const pidFile = path.join(here, 'data', 'boobook.pid');
const args = process.argv.slice(2);
const win = process.platform === 'win32', mac = process.platform === 'darwin';
const say = (s) => console.log(s);

async function up() {
  try { const r = await fetch(`${url}api/boot`, { signal: AbortSignal.timeout(2000) }); return r.ok; } catch { return false; }
}
function npm(...a) {
  // look beside the Node that is running this first, so Boobook's own copy of Node (the runtime folder) is enough
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || process.env.Path || '') };
  if (win) delete env.Path;
  const r = spawnSync('npm', a, { cwd: here, stdio: 'inherit', shell: win, env }); // npm is a .cmd file on Windows
  if (r.status !== 0) { say(`"npm ${a.join(' ')}" did not finish. Check your internet connection and try again.`); process.exit(1); }
}
function openBrowser() {
  const [cmd, a] = win ? ['cmd', ['/c', 'start', '', url]] : mac ? ['open', [url]] : ['xdg-open', [url]];
  try { const c = spawn(cmd, a, { stdio: 'ignore', detached: true, windowsHide: true }); c.on('error', () => say(`Open ${url} in your browser.`)); c.unref(); } catch { say(`Open ${url} in your browser.`); }
}

async function start() {
  if (Number(process.versions.node.split('.')[0]) < 20) { say('Node.js is too old. Install the current LTS version from https://nodejs.org and try again.'); process.exit(1); }
  if (!(await up())) {
    if (!fs.existsSync(path.join(here, 'node_modules', 'tsx'))) { say('First run: downloading what Boobook needs (a few minutes)...'); npm('install', '--no-fund', '--no-audit'); }
    if (!fs.existsSync(path.join(here, 'dist', 'index.html'))) { say('Building the app...'); npm('run', 'build'); }
    fs.mkdirSync(path.join(here, 'data'), { recursive: true });
    const out = fs.openSync(path.join(here, 'data', 'start.out'), 'a');
    const child = spawn(process.execPath, [path.join(here, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'server/index.ts'], { cwd: here, detached: true, stdio: ['ignore', out, out], windowsHide: true });
    fs.writeFileSync(pidFile, String(child.pid));
    child.unref();
    for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  }
  if (!(await up())) { say('Boobook did not start. Look at data/app.log and data/start.out in this folder to see why.'); process.exit(1); }
  say(`Boobook is running at ${url}`);
  if (!args.includes('--no-open') && process.env.BOOBOOK_NO_OPEN !== '1') openBrowser();
}

async function stop() {
  let pid = 0;
  try { pid = Number(fs.readFileSync(pidFile, 'utf8')); } catch { /* never started from here */ }
  if (!pid || !(await up())) { say('Boobook is not running (or was not started from this folder).'); try { fs.rmSync(pidFile); } catch { /* nothing to tidy */ } return; }
  try { process.kill(pid); } catch { /* already gone */ }
  try { fs.rmSync(pidFile); } catch { /* nothing to tidy */ }
  for (let i = 0; i < 10 && (await up()); i++) await new Promise((r) => setTimeout(r, 300));
  say((await up()) ? 'Something is still answering on that port, but it is not the Boobook started from this folder. Nothing else was stopped.' : 'Boobook stopped.');
}

/** Where each system keeps its "run this when I sign in" entry. Only this one entry is ever written or removed. */
export function autostartPlan(platform = process.platform, home = os.homedir(), node = process.execPath, script = path.join(here, 'start.mjs')) {
  if (platform === 'win32') {
    const q = (s) => s.replace(/'/g, "''");
    return { kind: 'registry', key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', name: 'Boobook', value: `powershell -NoProfile -WindowStyle Hidden -Command "& '${q(node)}' '${q(script)}' --no-open"` };
  }
  if (platform === 'darwin') {
    const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return { kind: 'file', file: path.join(home, 'Library', 'LaunchAgents', 'com.boobook.start.plist'), text: `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n  <key>Label</key><string>com.boobook.start</string>\n  <key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(script)}</string><string>--no-open</string></array>\n  <key>RunAtLoad</key><true/>\n</dict></plist>\n` };
  }
  return { kind: 'file', file: path.join(home, '.config', 'autostart', 'boobook.desktop'), text: `[Desktop Entry]\nType=Application\nName=Boobook\nExec="${node}" "${script}" --no-open\nX-GNOME-Autostart-enabled=true\n` };
}
function autostart(on) {
  const p = autostartPlan();
  if (p.kind === 'registry') {
    const r = on ? spawnSync('reg', ['add', p.key, '/v', p.name, '/t', 'REG_SZ', '/d', p.value, '/f'], { stdio: 'ignore' }) : spawnSync('reg', ['delete', p.key, '/v', p.name, '/f'], { stdio: 'ignore' });
    if (on && r.status !== 0) { say('Could not switch that on. You can still start Boobook with "Start Boobook".'); return; }
  } else if (on) { fs.mkdirSync(path.dirname(p.file), { recursive: true }); fs.writeFileSync(p.file, p.text); }
  else { try { fs.rmSync(p.file); } catch { /* was not on */ } }
  say(on ? `Done. Boobook will start by itself when you sign in to this computer. Then just open ${url}` : 'Done. Boobook no longer starts by itself.');
}

// The folder may be reached through a link (a Downloads or Documents folder moved to another drive, for example), so compare where both really are.
const real = (f) => { try { return fs.realpathSync.native(f); } catch { return path.resolve(f); } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  if (args.includes('--stop')) await stop();
  else if (args.includes('--autostart')) autostart(true);
  else if (args.includes('--autostart-off')) autostart(false);
  else await start();
}
