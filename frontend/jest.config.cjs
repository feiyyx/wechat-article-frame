const babelOptions = require('./babel-options.cjs');

module.exports = {
  rootDir: __dirname,
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts'],
  testEnvironment: 'jsdom',
  testEnvironmentOptions: { customExportConditions: ['node', 'node-addons'] },
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  clearMocks: true,
  restoreMocks: true,
  transform: { '^.+[.][jt]sx?$': ['babel-jest', babelOptions(true)] },
  moduleNameMapper: {
    '^vue$': require.resolve('vue/dist/vue.cjs.js'),
    '[.]scss$': '<rootDir>/test/style-mock.cjs',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
