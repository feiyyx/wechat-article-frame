const { existsSync } = require('node:fs');
const path = require('node:path');
const { loadEnvFile } = require('node:process');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const babelOptions = require('./babel-options.cjs');
const CopyWebpackPlugin = require('copy-webpack-plugin');
const tinyRoot = path.dirname(require.resolve('tinymce/package.json'));
const languageRoot = path.dirname(require.resolve('tinymce-i18n/package.json'));
const tinyRuntimeFiles = [
  'tinymce.min.js',
  'icons/default/icons.min.js',
  'themes/silver/theme.min.js',
  'models/dom/model.min.js',
  'skins/ui/oxide/skin.min.css',
  'skins/ui/oxide/content.min.css',
  'skins/content/default/content.min.css',
  'license.md',
  'notices.txt',
  ...['lists', 'link', 'image', 'table', 'wordcount', 'code'].map(
    (plugin) => `plugins/${plugin}/plugin.min.js`,
  ),
];

const envFile = path.resolve(__dirname, '.env');
if (existsSync(envFile)) loadEnvFile(envFile);

module.exports = (_env, argv) => {
  const production = argv.mode === 'production';
  const port = Number(process.env.FRONTEND_PORT ?? 8080);
  const backendUrl = new URL(process.env.BACKEND_URL ?? 'http://127.0.0.1:7001');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('FRONTEND_PORT 必须为 1～65535 的整数。');
  }
  if (!['http:', 'https:'].includes(backendUrl.protocol)) {
    throw new Error('BACKEND_URL 必须使用 HTTP 或 HTTPS。');
  }

  return {
    entry: path.resolve(__dirname, 'src/main.ts'),
    target: ['web', 'es2022'],
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: production ? 'assets/[name].[contenthash:8].js' : 'assets/[name].js',
      chunkFilename: 'assets/[name].[contenthash:8].js',
      publicPath: '/',
      clean: true,
    },
    devtool: production ? false : 'eval-cheap-module-source-map',
    resolve: {
      extensions: ['.tsx', '.ts', '.js'],
      alias: { '@': path.resolve(__dirname, 'src') },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              ...babelOptions(),
              cacheDirectory: true,
            },
          },
        },
        {
          test: /\.scss$/,
          use: [
            production ? MiniCssExtractPlugin.loader : 'style-loader',
            'css-loader',
            'sass-loader',
          ],
        },
        { test: /\.(svg|png|jpe?g|webp|woff2?)$/i, type: 'asset/resource' },
      ],
    },
    plugins: [
      new CopyWebpackPlugin({
        patterns: [
          ...tinyRuntimeFiles.map((file) => ({
            from: path.join(tinyRoot, file),
            to: `assets/tinymce/${file}`,
            info: { minimized: true },
          })),
          {
            from: path.join(languageRoot, 'langs8/zh-CN.js'),
            to: 'assets/tinymce/langs/zh-CN.js',
            info: { minimized: true },
          },
          { from: path.join(languageRoot, 'LICENSE.md'), to: 'assets/tinymce/langs/LICENSE.md' },
          { from: path.join(languageRoot, 'NOTICE.md'), to: 'assets/tinymce/langs/NOTICE.md' },
        ],
      }),
      new HtmlWebpackPlugin({
        template: path.resolve(__dirname, 'public/index.html'),
        favicon: path.resolve(__dirname, 'public/favicon.svg'),
      }),
      new webpack.DefinePlugin({
        __VUE_OPTIONS_API__: true,
        __VUE_PROD_DEVTOOLS__: false,
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
      }),
      ...(production
        ? [new MiniCssExtractPlugin({ filename: 'assets/[name].[contenthash:8].css' })]
        : []),
    ],
    optimization: { splitChunks: { chunks: 'all' }, runtimeChunk: 'single' },
    // The editor fetches TinyMCE on demand; keep size checks for application bundles.
    performance: { assetFilter: (filename) => !filename.startsWith('assets/tinymce/') },
    devServer: {
      host: process.env.FRONTEND_HOST ?? '127.0.0.1',
      port,
      hot: true,
      historyApiFallback: true,
      static: false,
      proxy: [{ context: ['/api'], target: backendUrl.href, changeOrigin: true }],
      client: { overlay: { errors: true, warnings: false } },
    },
  };
};
