// Rebuilds the throwaway database used by the end-to-end tests.
//
// The real GCAIMP database is never touched: the three schema scripts are read from the repository,
// and only their `CREATE DATABASE GCAIMP` / `USE GCAIMP` statements are rewritten to GCAIMP_E2E.
// Run directly with `node e2e/db.mjs`, or through `npm run e2e`, which calls it first.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const E2E_DATABASE = 'GCAIMP_E2E';

const SERVER = process.env.GCAIMP_E2E_SERVER ?? 'localhost\\SQLEXPRESS';
const SQLCMD = process.env.SQLCMD ?? 'sqlcmd';
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Same order the milestone scripts are meant to run in: tables, then procedures, then seed data.
const SCHEMA_FILES = ['Tables.sql', 'Procedures.sql', 'Insertions.sql'];

const DATABASE_STATEMENT = /\b(CREATE\s+DATABASE|USE)\s+GCAIMP\b/gi;

/** Points every database statement at the E2E database and fails if the real name survives. */
export function rewriteForE2E(sql) {
  const rewritten = sql.replace(DATABASE_STATEMENT, (_match, keyword) => `${keyword} ${E2E_DATABASE}`);
  if (/\b(CREATE\s+DATABASE|USE)\s+GCAIMP\b/i.test(rewritten)) {
    throw new Error('A statement still targets GCAIMP. Refusing to run against the real database.');
  }
  return rewritten;
}

function runSqlcmd(args) {
  const result = spawnSync(SQLCMD, ['-S', SERVER, '-E', '-C', '-I', '-b', ...args], { encoding: 'utf8' });
  if (result.status !== 0) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
    throw new Error(
      `sqlcmd exited with ${result.status ?? result.error?.message}.\n${output}\n` +
        `Check that SQL Server is running at ${SERVER} and that sqlcmd is on PATH (or set SQLCMD).`,
    );
  }
}

/** Drops GCAIMP_E2E if it exists, then recreates it from the milestone scripts. Returns the script path. */
export function resetDatabase() {
  runSqlcmd([
    '-Q',
    `IF DB_ID(N'${E2E_DATABASE}') IS NOT NULL BEGIN ` +
      `ALTER DATABASE ${E2E_DATABASE} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; ` +
      `DROP DATABASE ${E2E_DATABASE}; END`,
  ]);

  const script = SCHEMA_FILES.map((file) => rewriteForE2E(readFileSync(join(REPO_ROOT, file), 'utf8'))).join('\nGO\n');
  const dir = mkdtempSync(join(tmpdir(), 'gcaimp-e2e-'));
  const path = join(dir, 'e2e-schema.sql');
  writeFileSync(path, script, 'utf8');

  runSqlcmd(['-i', path]);
  return path;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = resetDatabase();
  console.log(`Reset ${E2E_DATABASE} from ${SCHEMA_FILES.join(', ')} (script: ${path})`);
}
