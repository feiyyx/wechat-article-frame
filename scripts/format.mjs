import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import * as prettier from 'prettier';

const codeExtensions = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx']);
const formattedExtensions = new Set([...codeExtensions, '.json', '.scss', '.html']);
const ignoredDirectories = new Set([
	'node_modules',
	'dist',
	'coverage',
	'data',
	'uploads',
	'logs',
	'run',
	'.npm-cache',
]);

async function collectFiles(directory) {
	const files = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
			files.push(...(await collectFiles(path)));
		} else if (entry.isFile() && formattedExtensions.has(extname(entry.name))) {
			const info = await prettier.getFileInfo(path, { ignorePath: '.prettierignore' });
			if (!info.ignored) {
				files.push(path);
			}
		}
	}
	return files;
}

// Fix structural rules before Prettier, then restore project-specific wrapping afterwards.
// Prettier otherwise collapses short imports/destructuring and empty function bodies.
export async function formatSource(source, path, eslint = new ESLint({ fix: true })) {
	const code = codeExtensions.has(extname(path));
	async function applyRules(text) {
		if (!code) {
			return text;
		}
		const [result] = await eslint.lintText(text, { filePath: path });
		if (result.fatalErrorCount) {
			throw new Error(`${path}: ${result.messages[0].message}`);
		}
		return result.output ?? text;
	}
	const options = await prettier.resolveConfig(path, { editorconfig: true });
	const structural = await applyRules(source);
	const formatted = await prettier.format(structural, { ...options, filepath: path });
	return applyRules(formatted);
}

async function main() {
	const mode = process.argv[2];
	if (!['--write', '--check'].includes(mode)) {
		throw new Error('使用 node scripts/format.mjs --write 或 --check。');
	}
	const files = ['package.json', 'tsconfig.base.json', '.prettierrc.json', 'eslint.config.cjs'];
	for (const directory of ['frontend', 'backend', 'scripts']) {
		files.push(...(await collectFiles(directory)));
	}
	const eslint = new ESLint({ fix: true });
	let changed = 0;
	for (const path of files.sort()) {
		const original = await readFile(path, 'utf8');
		const formatted = await formatSource(original, path, eslint);
		if (formatted === original) {
			continue;
		}
		changed++;
		if (mode === '--write') {
			await writeFile(path, formatted);
		} else {
			console.error(`格式不符：${path}`);
		}
	}
	console.log(
		`已检查 ${files.length} 个文件，${changed} 个${mode === '--write' ? '已格式化' : '格式不符'}。`,
	);
	if (mode === '--check' && changed > 0) {
		process.exitCode = 1;
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
