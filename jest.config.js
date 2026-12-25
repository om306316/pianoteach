const { existsSync } = require('node:fs');
const { join } = require('node:path');

// test:all passes Jest's --ci locally too. Only the environment and marker opt in.
const localWorkers = !process.env.CI && !process.env.GITHUB_ACTIONS &&
  existsSync(join(__dirname, '.keyflow-local', 'debug.ps1'));

module.exports = {
  preset: 'jest-expo',
  maxWorkers: localWorkers ? '50%' : 1,
  testMatch: ['**/*.ui.test.tsx'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
