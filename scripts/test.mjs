import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

const run = (command, args, env = process.env) => execFileSync(command, args, { stdio: 'inherit', env });
let directory;
let binaries;
let started = false;
let databaseUrl = process.env.TEST_DATABASE_URL;
try {
  if (!databaseUrl) {
    binaries = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
    directory = mkdtempSync(join(tmpdir(), 'tradehub-test-'));
    run(join(binaries, 'initdb'), ['-D', join(directory, 'data'), '-A', 'trust', '--no-locale', '--encoding=UTF8']);
    run(join(binaries, 'pg_ctl'), ['-D', join(directory, 'data'), '-l', join(directory, 'server.log'),
      '-o', `-h '' -k ${directory}`, 'start']);
    started = true;
    run(join(binaries, 'createdb'), ['-h', directory, 'tradehub_test']);
    databaseUrl = `postgresql://${encodeURIComponent(userInfo().username)}@localhost/tradehub_test?host=${encodeURIComponent(directory)}`;
  }
  if (!new URL(databaseUrl).pathname.endsWith('_test')) throw new Error('Test database name must end in _test.');
  const env = { ...process.env, DATABASE_URL: databaseUrl, TEST_DATABASE_URL: databaseUrl,
    NODE_ENV: 'test', PAPER_EXECUTION_MODE: 'INTERNAL', ALPACA_API_KEY: '', ALPACA_SECRET_KEY: '', GEMINI_API_KEY: '' };
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run this script using npm test.');
  run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], env);
  run(process.execPath, [npm, 'run', 'build'], env);
  run(process.execPath, ['--test', 'tests/integration.test.mjs'], env);
} catch (error) {
  if (error.code === 'ENOENT') console.error('Install PostgreSQL server tools or set TEST_DATABASE_URL to an isolated database ending in _test.');
  else console.error(error.message);
  process.exitCode = 1;
} finally {
  if (started) run(join(binaries, 'pg_ctl'), ['-D', join(directory, 'data'), '-m', 'fast', 'stop']);
  if (directory) rmSync(directory, { recursive: true, force: true });
}
