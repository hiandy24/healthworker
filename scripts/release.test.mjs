import { test } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './release.mjs';

function fixture() {
  const databaseId = '00000000-0000-4000-8000-000000000123';
  const main = 'healthworker';
  const mcp = 'healthworker-mcp';
  const origin = 'https://health.tokenflare.top';
  const scripts = [
    { id: main, tag: 'a'.repeat(32) },
    { id: mcp, tag: 'b'.repeat(32) },
  ];
  const env = {
    WORKERS_CI_BRANCH: 'main',
    CLOUDFLARE_ACCOUNT_ID: 'c'.repeat(32),
    CLOUDFLARE_API_TOKEN: 'synthetic',
    WRANGLER_CI_OVERRIDE_NAME: main,
    WRANGLER_CI_MATCH_TAG: scripts[0].tag,
    HW_DATABASE_ID: databaseId,
  };
  const text = (name, value) => ({ name, text: value, type: 'plain_text' });
  const bindings = {
    [main]: [
      { name: 'DB', type: 'd1', id: databaseId },
      { name: 'ASSETS', type: 'assets' },
      text('APP_ENV', 'production'),
      text('APP_ORIGIN', origin),
      ...[
        'ACCESS_AUD',
        'ACCESS_ISSUER',
        'ACCESS_IMPORT_TOKEN_IDS',
        'OWNER_EMAILS',
      ].map((name) => text(name, 'synthetic')),
    ],
    [mcp]: [
      text('AGENT_BASE_URL', origin),
      ...['AGENT_CLIENT_ID', 'AGENT_CLIENT_SECRET', 'MCP_PATH_TOKEN'].map(
        (name) => ({ name, type: 'secret_text' }),
      ),
    ],
  };
  const trace = [];
  const build = {
    name: main,
    main: 'index.js',
    no_bundle: true,
    vars: { APP_ENV: 'production' },
    assets: {
      binding: 'ASSETS',
      directory: '../client',
      run_worker_first: ['/api', '/api/*'],
    },
  };
  const options = {
    loadBuild: () => build,
    api(path) {
      if (path === '/workers/scripts') return scripts;
      const [, name, operation] =
        /^\/workers\/scripts\/(healthworker(?:-mcp)?)\/(settings|subdomain)$/.exec(
          path,
        );
      return operation === 'settings'
        ? { bindings: bindings[name] }
        : { enabled: name === mcp, previews_enabled: name === mcp };
    },
    run(config, childEnv, dryRun) {
      const { name } = config;
      assert.equal(
        childEnv.WRANGLER_CI_MATCH_TAG,
        scripts.find((s) => s.id === name).tag,
      );
      assert.equal(childEnv.WRANGLER_CI_OVERRIDE_NAME, name);
      assert.equal(config.workers_dev, name === mcp);
      assert.equal(config.preview_urls, name === mcp);
      assert.equal(config.routes, undefined);
      assert.equal(config.keep_vars, true);
      assert.ok(!JSON.stringify(config).includes('synthetic'));
      if (name === main)
        assert.equal(config.d1_databases[0].database_id, databaseId);
      else assert.equal(config.d1_databases, undefined);
      trace.push((dryRun ? 'bundle ' : 'deploy ') + name);
    },
    migrate(args) {
      assert.equal(args.databaseId, databaseId);
      assert.equal(args.env, env);
      trace.push('migrate');
    },
  };
  return { env, options, bindings, trace, build };
}

test('existing targets, both dry runs, migration, then main and MCP', async () => {
  const { env, options, trace } = fixture();
  await release(env, options);
  assert.deepEqual(trace, [
    'bundle healthworker',
    'bundle healthworker-mcp',
    'migrate',
    'deploy healthworker',
    'deploy healthworker-mcp',
  ]);
});

test('wrong branch, wrong target, binding drift, or missing credentials stop before migration', async () => {
  for (const change of [
    (f) => (f.env.WORKERS_CI_BRANCH = 'pr'),
    (f) => (f.env.WRANGLER_CI_MATCH_TAG = 'a'),
    (f) => (f.env.WRANGLER_CI_OVERRIDE_NAME = 'other'),
    (f) => (f.env.CLOUDFLARE_API_TOKEN = ''),
    (f) => (f.build.vars.APP_ENV = 'local'),
    (f) => (f.build.assets.run_worker_first = []),
    (f) => (f.bindings.healthworker[0].id = 'another-db'),
    (f) => f.bindings.healthworker.pop(),
    (f) => f.bindings.healthworker.push({ name: 'X', type: 'r2_bucket' }),
    (f) =>
      f.bindings.healthworker.push({
        name: 'LOCAL_AUTH_MOCK',
        type: 'plain_text',
      }),
    (f) => f.bindings['healthworker-mcp'].pop(),
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(release(f.env, f.options));
    assert.deepEqual(f.trace, []);
  }
});

test('a failed stage prevents all later stages', async () => {
  for (const stage of [
    'bundle healthworker-mcp',
    'migrate',
    'deploy healthworker',
  ]) {
    const { env, options, trace } = fixture();
    const method = stage === 'migrate' ? 'migrate' : 'run';
    const original = options[method];
    options[method] = (...args) => {
      original(...args);
      if (trace.at(-1) === stage) throw new Error('synthetic failure');
    };
    await assert.rejects(release(env, options), /synthetic failure/);
    assert.equal(trace.at(-1), stage);
  }
});
