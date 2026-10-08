import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkEnvironment } from './check-environment.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const [command, target, ...extra] = process.argv.slice(2);
const children = new Set();

function stopChildren(signal = 'SIGTERM') {
  for (const child of children) {
    try {
      if (process.platform === 'win32') child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') console.error(error.message);
    }
  }
}

function runWorkspace(workspace) {
  const args = ['run', command, '--workspace', workspace];
  const executable = process.env.npm_execpath ? process.execPath : 'npm';
  const child = spawn(executable, process.env.npm_execpath ? [process.env.npm_execpath, ...args] : args, {
    cwd: root,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  });
  children.add(child);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      children.delete(child);
      if (code === 0) resolve();
      else reject(new Error(`${workspace} 的 ${command} 已终止（${signal ?? code}）。`));
    });
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopChildren(signal);
    process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}

try {
  checkEnvironment();
  if (!['dev', 'build'].includes(command) || extra.length || (target && !manifest.workspaces.includes(target))) {
    throw new Error('用法：npm run dev 或 npm run build；单独运行使用 :frontend / :backend。');
  }
  const workspaces = target ? [target] : manifest.workspaces;
  const missing = workspaces.filter((workspace) => {
    const pkg = JSON.parse(readFileSync(new URL(`../${workspace}/package.json`, import.meta.url), 'utf8'));
    return !pkg.scripts?.[command];
  });
  if (missing.length) {
    throw new Error(missing.map((name) => `${name} 的 ${command} 尚未配置，将在 ${name === 'frontend' ? 'C02' : 'C03'} 接通。`).join('\n'));
  }
  if (command === 'dev') await Promise.all(workspaces.map(runWorkspace));
  else for (const workspace of workspaces) await runWorkspace(workspace);
} catch (error) {
  stopChildren();
  console.error(error.message);
  process.exitCode = 1;
}
