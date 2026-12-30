const { existsSync } = require('node:fs');
const { join } = require('node:path');

// Keep account modules lazy in Metro, but load them through Jest's CommonJS mocks in tests.
const script = '\\.[jt]sx?$';
const [babel, options] = require('jest-expo/jest-preset').transform[script];

// test:all passes Jest's --ci locally too. Only the environment and marker opt in.
const localWorkers = !process.env.CI && !process.env.GITHUB_ACTIONS &&
  existsSync(join(__dirname, '.keyflow-local', 'debug.ps1'));

module.exports = {
  preset: 'jest-expo',
  transform: { [script]: [babel, { ...options, plugins: ['@babel/plugin-transform-dynamic-import'] }] },
  maxWorkers: localWorkers ? '50%' : 1,
  testMatch: ['**/*.ui.test.tsx'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
