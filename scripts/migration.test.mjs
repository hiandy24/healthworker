import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ensureMigration } from './migration.mjs';

test('upgrade once, record in Wrangler ledger and preserve earlier data', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
    INSERT INTO d1_migrations(name) VALUES ('0000_silent_liz_osborn.sql'),('0001_workout_guards.sql'),('0002_exercise_name_unique.sql');
    CREATE TABLE workouts(notes TEXT);
    INSERT INTO workouts VALUES ('synthetic');`);
  let bookmarks = 0;
  const settings = {
    databaseId: 'fixture',
    env: {},
    api(path, method, body) {
      if (path.endsWith('/bookmark')) {
        bookmarks++;
        return { bookmark: 'synthetic' };
      }
      assert.equal(method, 'POST');
      return body.batch.map(({ sql, params = [] }) => ({
        success: true,
        results: db.prepare(sql).all(...params),
      }));
    },
  };
  await ensureMigration(settings);
  await ensureMigration(settings);
  assert.equal(bookmarks, 1);
  assert.equal(
    db.prepare('SELECT notes FROM workouts').get().notes,
    'synthetic',
  );
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM body_measurements').get().n,
    0,
  );
  db.exec('DROP INDEX body_date_time');
  await assert.rejects(ensureMigration(settings), /Unexpected D1/);
});

test('only the exact externally verified migration and DB may skip D1 API access', async () => {
  const env = {
    HW_VERIFIED_SCHEMA:
      'test:8618ec672adbea8543110bcde58d84de1ce79a512468a592d47a7263ff1870f5',
  };
  const api = () => assert.fail('Should not access D1');
  await ensureMigration({ env, api, databaseId: 'test' });
  await assert.rejects(
    ensureMigration({ env, api, databaseId: 'other' }),
    /does not match/,
  );
});
