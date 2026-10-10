const { defineConfig, globalIgnores } = require('eslint/config');
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');
const globals = require('globals');
const prettierRecommended = require('eslint-plugin-prettier/recommended');

const unusedVariables = {
	argsIgnorePattern: '^_',
	varsIgnorePattern: '^_',
	caughtErrorsIgnorePattern: '^_',
};

module.exports = defineConfig(
	globalIgnores([
		'**/node_modules/**',
		'.npm-cache/**',
		'**/dist/**',
		'**/coverage/**',
		'**/data/**',
		'**/uploads/**',
		'**/logs/**',
		'**/run/**',
	]),
	{ linterOptions: { reportUnusedDisableDirectives: 'error' } },
	{
		files: ['**/*.{js,cjs,mjs}'],
		extends: [js.configs.recommended],
		languageOptions: { globals: globals.node },
		rules: { 'no-unused-vars': ['error', unusedVariables] },
	},
	{
		files: ['**/*.{ts,tsx}'],
		extends: [js.configs.recommended, tseslint.configs.recommended],
		languageOptions: { globals: globals.node },
		rules: { '@typescript-eslint/no-unused-vars': ['error', unusedVariables] },
	},
	{
		files: ['frontend/**/*.{ts,tsx}'],
		languageOptions: { globals: { ...globals.browser, module: 'readonly' } },
	},
	prettierRecommended,
);
