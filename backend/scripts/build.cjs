const { execFileSync } = require('node:child_process');
const { mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
rmSync(output, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [require.resolve('typescript/bin/tsc'), '-p', path.join(root, 'tsconfig.build.json')],
  { stdio: 'inherit' },
);
const source = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
mkdirSync(output, { recursive: true });
writeFileSync(
  path.join(output, 'package.json'),
  `${JSON.stringify(
    {
      name: source.name,
      version: source.version,
      private: true,
      egg: { framework: 'egg', typescript: false },
      dependencies: source.dependencies,
    },
    null,
    2,
  )}\n`,
);
