// Run only as the Workers Builds deploy command, after tests and vite build.
import { spawnSync } from 'node:child_process';
import { readFile, stat, writeFile, mkdtemp, rm } from 'node:fs/promises';
import process from 'node:process';
import { ensureMigration } from './migration.mjs';

const main = 'healthworker';
const mcp = 'healthworker-mcp';
const origin = 'https://health.tokenflare.top';
const hexId = /^[0-9a-f]{32}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

function cloudflare(env) {
  const url =
    'https://api.cloudflare.com/client/v4/accounts/' +
    env.CLOUDFLARE_ACCOUNT_ID;
  return async (path, method = 'GET', body) => {
    const response = await globalThis.fetch(url + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: globalThis.AbortSignal.timeout(60000),
      body: JSON.stringify(body),
    });
    // Neither API payloads nor Wrangler output are safe for public build logs.
    const json = await response.json().catch(() => null);
    requireThat(
      response.ok && json?.success,
      `Cloudflare ${path.startsWith('/d1/') ? 'D1' : 'Workers'} ${method} failed (HTTP ${response.status}).`,
    );
    return json.result;
  };
}

async function readBuild() {
  for (const path of [
    'dist/healthworker/index.js',
    'dist/client/index.html',
    'mcp/src/index.ts',
  ])
    requireThat((await stat(path)).size > 0, 'Missing build output.');
  return JSON.parse(await readFile('dist/healthworker/wrangler.json', 'utf8'));
}

function configFor(name, settings, subdomain, databaseId, build) {
  const bindings = new Map(settings.bindings.map((b) => [b.name, b]));
  const value = (name) =>
    bindings.get(name)?.type === 'plain_text'
      ? bindings.get(name).text
      : undefined;
  // keep_vars preserves text, JSON and secrets. Refuse unexpected resources
  // instead of silently removing a binding installed outside this pipeline.
  for (const { name: key, type } of settings.bindings)
    requireThat(
      ['plain_text', 'json', 'secret_text', 'secret_key'].includes(type) ||
        (name === main &&
          ((key === 'ASSETS' && type === 'assets') ||
            (key === 'DB' && type === 'd1'))),
      'Unexpected Worker resource binding.',
    );
  requireThat(
    !bindings.has('LOCAL_AUTH_MOCK'),
    'Local authentication is forbidden.',
  );
  requireThat(
    typeof subdomain.enabled === 'boolean' &&
      typeof subdomain.previews_enabled === 'boolean',
    'Missing workers.dev policy.',
  );
  const base = {
    name,
    compatibility_date: settings.compatibility_date,
    compatibility_flags: settings.compatibility_flags,
    keep_vars: true,
    workers_dev: subdomain.enabled,
    preview_urls: subdomain.previews_enabled,
    observability: { enabled: false },
  };
  if (name === mcp) {
    requireThat(value('AGENT_BASE_URL') === origin, 'Wrong MCP upstream.');
    for (const key of [
      'AGENT_CLIENT_ID',
      'AGENT_CLIENT_SECRET',
      'MCP_PATH_TOKEN',
    ])
      requireThat(
        bindings.get(key)?.type === 'secret_text',
        `Missing MCP secret ${key}.`,
      );
    return { ...base, main: '../../mcp/src/index.ts' };
  }
  requireThat(
    !subdomain.enabled && !subdomain.previews_enabled,
    'Unexpected public main Worker endpoint.',
  );
  requireThat(
    value('APP_ENV') === 'production' && value('APP_ORIGIN') === origin,
    'Wrong production environment.',
  );
  for (const key of [
    'ACCESS_ISSUER',
    'ACCESS_AUD',
    'OWNER_EMAILS',
    'ACCESS_IMPORT_TOKEN_IDS',
  ])
    requireThat(
      value(key)?.trim() || bindings.get(key)?.type === 'secret_text',
      `Missing ${key}.`,
    );
  requireThat(
    bindings.get('DB')?.type === 'd1' && bindings.get('DB').id === databaseId,
    'Wrong D1 binding.',
  );
  requireThat(
    bindings.get('ASSETS')?.type === 'assets',
    'Missing ASSETS binding.',
  );
  return {
    ...base,
    main: '../healthworker/index.js',
    no_bundle: true,
    compatibility_date: build.compatibility_date,
    compatibility_flags: build.compatibility_flags,
    assets: build.assets,
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'healthworker-production',
        database_id: databaseId,
      },
    ],
  };
}

async function wrangler(config, env, dryRun) {
  // A sibling of dist/healthworker so the built assets path stays relative.
  const dir = await mkdtemp('dist/.release-');
  try {
    const file = dir + '/wrangler.json';
    await writeFile(file, JSON.stringify(config), { mode: 0o600 });
    const args = [
      'node_modules/wrangler/bin/wrangler.js',
      'deploy',
      '--config',
      file,
    ];
    if (dryRun) args.push('--dry-run');
    const stage = (dryRun ? 'Bundle ' : 'Deploy ') + config.name;
    process.stdout.write(stage + '\n');
    const { status, stderr } = spawnSync(process.execPath, args, {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      encoding: 'utf8',
    });
    const code = stderr?.match(/\[code: (\d+)\]/i)?.[1];
    requireThat(
      status === 0,
      stage + ' failed' + (code ? ' (Cloudflare ' + code + ')' : '') + '.',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function release(
  env,
  {
    api = cloudflare(env),
    loadBuild = readBuild,
    run = wrangler,
    migrate = ensureMigration,
  } = {},
) {
  const databaseId = env.HW_DATABASE_ID;
  requireThat(env.WORKERS_CI_BRANCH === 'main', 'Only main can release.');
  requireThat(
    !env.WRANGLER_CI_OVERRIDE_NAME || env.WRANGLER_CI_OVERRIDE_NAME === main,
    'Wrong build target.',
  );
  requireThat(
    hexId.test(env.CLOUDFLARE_ACCOUNT_ID) &&
      env.CLOUDFLARE_API_TOKEN &&
      uuid.test(databaseId),
    'Missing account, token or HW_DATABASE_ID.',
  );
  const build = await loadBuild();
  requireThat(
    build.name === main &&
      build.main === 'index.js' &&
      build.no_bundle === true &&
      build.vars?.APP_ENV === 'production' &&
      !('LOCAL_AUTH_MOCK' in build.vars) &&
      build.assets?.binding === 'ASSETS' &&
      build.assets.directory === '../client' &&
      JSON.stringify(build.assets.run_worker_first) ===
        JSON.stringify(['/api', '/api/*']),
    'Expected production Vite output.',
  );
  const scripts = await api('/workers/scripts');
  const targets = [];
  for (const name of [main, mcp]) {
    const tag = scripts.find((s) => s.id === name)?.tag;
    requireThat(hexId.test(tag), `Existing Worker ${name} not found.`);
    if (name === main && env.WRANGLER_CI_MATCH_TAG)
      requireThat(tag === env.WRANGLER_CI_MATCH_TAG, 'Wrong main Worker tag.');
    const base = '/workers/scripts/' + name;
    const [settings, subdomain] = await Promise.all([
      api(base + '/settings'),
      api(base + '/subdomain'),
    ]);
    const config = configFor(name, settings, subdomain, databaseId, build);
    // Wrangler's CI name can override even --name. Keep tag verification
    // enabled, but bind it to the actual target for each subprocess.
    const scopedEnv = {
      ...env,
      WRANGLER_CI_OVERRIDE_NAME: name,
      WRANGLER_CI_MATCH_TAG: tag,
      WRANGLER_SEND_METRICS: 'false',
    };
    targets.push([config, scopedEnv]);
  }
  for (const target of targets) await run(...target, true);
  await migrate({ api, databaseId, env });
  for (const target of targets) await run(...target, false);
}

if (import.meta.main) {
  await release(process.env).catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
