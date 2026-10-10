const { defineConfig, globalIgnores } = require('eslint/config');
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');
const globals = require('globals');
const stylistic = require('@stylistic/eslint-plugin');

const indentationRules = stylistic.configs.customize({ indent: 'tab', semi: true }).rules;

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
	{
		plugins: { '@stylistic': stylistic },
		rules: {
			'arrow-body-style': ['error', 'always'],
			curly: ['error', 'all'],
			'@stylistic/indent': indentationRules['@stylistic/indent'],
			'@stylistic/indent-binary-ops': indentationRules['@stylistic/indent-binary-ops'],
			'@stylistic/jsx-indent-props': indentationRules['@stylistic/jsx-indent-props'],
			'@stylistic/no-trailing-spaces': 'error',
			'@stylistic/comma-dangle': ['error', 'always-multiline'],
			'@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: false }],
			'@stylistic/curly-newline': [
				'error',
				{
					consistent: true,
					ArrowFunctionExpression: 'always',
					FunctionDeclaration: 'always',
					FunctionExpression: 'always',
					Property: 'always',
				},
			],
			'@stylistic/exp-list-style': [
				'error',
				{
					overrides: {
						'{}': { singleLine: { spacing: 'always', maxItems: 3 } },
						'[]': 'off',
						'()': 'off',
						'<>': 'off',
					},
				},
			],
		},
	},
);
