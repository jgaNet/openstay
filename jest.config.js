import 'dotenv/config';
import { createRequire } from 'module';
import { pathsToModuleNameMapper } from 'ts-jest';

const tsconfig = createRequire(import.meta.url)('./tsconfig.json');

const isCI = process.env.CI === 'true';

// The end-to-end suites sign in as the administrator the application is seeded with, and it seeds
// one only when both are set (there is no default), so the test run sets them.
process.env.ADMIN_IDENTIFIER ||= 'admin@admin.fr';
process.env.ADMIN_PASSWORD ||= 'admin';

// The end-to-end suites boot the application on PostgreSQL databases of their own, made on the test server and dropped
// after the run (src/Architecture/Infrastructure/Postgres/testDatabase.ts, jest.global-teardown.mjs).
process.env.TEST_DATABASE_URL ||= 'postgresql://postgres@127.0.0.1:55432/postgres';
process.env.OPENSTAY_TEST_RUN ||= Math.random().toString(36).slice(2, 10);

export default {
  verbose: true,
  collectCoverage: false,
  resetModules: true,
  restoreMocks: true,
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: './tsconfig.test.json' }],
  },
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  // The end-to-end suites boot the whole application (bcrypt seed included) in beforeAll.
  testTimeout: 20000,
  globalTeardown: '<rootDir>/jest.global-teardown.mjs',
  moduleNameMapper: pathsToModuleNameMapper(tsconfig.compilerOptions.paths),
  moduleDirectories: ['node_modules', 'src'],
  modulePathIgnorePatterns: ['<rootDir>/dist/'],
  collectCoverageFrom: ['<rootDir>/src/**/*.ts'],
  coveragePathIgnorePatterns: ['<rootDir>/dist/', '/node_modules/'],
  coverageProvider: 'v8',
  coverageReporters: isCI ? ['json'] : ['text'],
};
