import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export function assertVersions(nodeVersion, npmVersion) {
  for (const [tool, actual] of Object.entries({ node: nodeVersion, npm: npmVersion })) {
    const expected = manifest.engines[tool];
    if (actual !== expected) {
      throw new Error(
        `${tool} 版本不符：需要 ${expected}，当前 ${actual ?? '未知'}。请按 README 切换环境。`,
      );
    }
  }
}

export function checkEnvironment() {
  const agent = process.env.npm_config_user_agent;
  if (agent && !agent.startsWith('npm/')) {
    throw new Error('本项目使用 npm，请按 README 使用固定版本，不要生成其他包管理器的锁文件。');
  }
  const npmVersion = agent
    ? /^npm\/(\S+)/.exec(agent)?.[1]
    : execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assertVersions(process.versions.node, npmVersion);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkEnvironment();
    console.log(`环境检查通过：Node ${manifest.engines.node} / npm ${manifest.engines.npm}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
