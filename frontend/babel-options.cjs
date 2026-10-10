module.exports = (testing = false) => {
	return {
		babelrc: false,
		configFile: false,
		presets: [
			...(testing ? [['@babel/preset-env', { targets: { node: 'current' } }]] : []),
			['@babel/preset-typescript', { allExtensions: true, isTSX: true }],
		],
		plugins: ['@vue/babel-plugin-jsx'],
	};
};
