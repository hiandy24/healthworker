// Only 0003, an additive table + index, is approved for this release.
// A future migration must be reviewed before this pipeline can deploy it.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const baseline = [
  '0000_silent_liz_osborn.sql',
  '0001_workout_guards.sql',
  '0002_exercise_name_unique.sql',
];
const next = '0003_body_measurements.sql';
const sha = '8618ec672adbea8543110bcde58d84de1ce79a512468a592d47a7263ff1870f5';
const files = [...baseline, next];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function ensureMigration({ api, databaseId, env }) {
  const found = (await readdir('migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  if (!same(found, files))
    throw new Error('Review unrecognized migrations before publishing.');
  const sql = await readFile('migrations/' + next, 'utf8');
  if (createHash('sha256').update(sql).digest('hex') !== sha)
    throw new Error('The approved migration has changed.');

  // The owner can pre-apply and verify the table outside Builds. Pin the
  // exact database and SQL digest to deploy without granting the CI token D1 access.
  if (env.HW_VERIFIED_SCHEMA) {
    if (env.HW_VERIFIED_SCHEMA !== databaseId + ':' + sha)
      throw new Error('Database migration approval does not match.');
    return;
  }

  const base = '/d1/database/' + databaseId;
  async function run(body) {
    const rows = await api(base + '/query', 'POST', body);
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some((row) => !row.success)
    )
      throw new Error('D1 schema check failed.');
    return rows;
  }
  async function applied() {
    const [ledger, objects] = await run({
      batch: [
        { sql: 'SELECT name FROM d1_migrations ORDER BY id' },
        {
          sql: "SELECT type,name FROM sqlite_master WHERE name IN ('body_measurements','body_date_time') ORDER BY name",
        },
      ],
    });
    const names = ledger.results.map((r) => r.name);
    const schema = objects.results.map((r) => r.type + ':' + r.name);
    if (
      same(names, files) &&
      same(schema, ['index:body_date_time', 'table:body_measurements'])
    )
      return true;
    if (same(names, baseline) && !schema.length) return false;
    throw new Error(
      'Unexpected D1 migration state. Stopping before deployment.',
    );
  }
  if (await applied()) return;
  const recovery = await api(base + '/time_travel/bookmark');
  if (!recovery?.bookmark) throw new Error('D1 recovery point unavailable.');
  // Add both schema objects and the Wrangler ledger entry in one batch.
  await run({
    batch: [
      ...sql
        .split('--> statement-breakpoint')
        .map((part) => ({ sql: part.trim() })),
      { sql: 'INSERT INTO d1_migrations(name) VALUES (?)', params: [next] },
    ],
  });
  if (!(await applied())) throw new Error('D1 schema verification failed.');
}
