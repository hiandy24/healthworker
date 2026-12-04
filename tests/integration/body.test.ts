import { applyD1Migrations, env, SELF } from 'cloudflare:test';
import { beforeAll, expect, it } from 'vitest';
import { bodyListSchema, bodyResponseSchema } from '../../src/shared/body';
import { summaryResponseSchema } from '../../src/shared/stats';
import type { Bindings } from '../../src/worker/auth';

const binding = env as unknown as Bindings & {
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
beforeAll(() => applyD1Migrations(binding.DB, binding.TEST_MIGRATIONS));

const origin = 'http://127.0.0.1:5173';
const path = '/api/v1/body-measurements';
function write(
  url: string,
  method: string,
  value?: unknown,
  headers: Record<string, string> = {},
) {
  return SELF.fetch(origin + url, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
}
const create = (value: unknown, key = crypto.randomUUID()) =>
  write(path, 'POST', value, { 'Idempotency-Key': key });

async function list(range: string) {
  const response = await SELF.fetch(origin + path + range);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  return bodyListSchema.parse(await response.json()).data;
}

it('keeps multiple readings per day, sparse fields and [from,to) without changing workout statistics', async () => {
  const range = '?from=2024-02-29&to=2024-03-02';
  const summary = async () => {
    const response = await SELF.fetch(origin + '/api/v1/stats/summary' + range);
    return summaryResponseSchema.parse(await response.json()).data;
  };
  const before = await summary();
  const values = [
    { localDate: '2024-03-01', weightKg: 84.2 },
    { localDate: '2024-02-29', localTime: '22:10', waistCm: 91.7 },
    {
      localDate: '2024-02-29',
      localTime: '07:05',
      bodyFatPercent: 18.5,
      bodyFatMethod: 'bia',
      notes: 'Synthetic device',
    },
    { localDate: '2024-03-02', skeletalMuscleKg: 32 },
  ];
  for (const value of values) expect((await create(value)).status).toBe(201);
  const rows = await list(range);
  expect(rows).toMatchObject(values.slice(0, 3));
  expect(rows[0]).toMatchObject({
    localTime: null,
    waistCm: null,
    bodyFatPercent: null,
    bodyFatMethod: null,
    skeletalMuscleKg: null,
    notes: null,
  });
  expect(rows[2]?.weightKg).toBeNull();
  expect(await list('?to=2024-03-29')).toMatchObject([values[3], values[0]]);
  expect(await summary()).toEqual(before);
});

it('serializes concurrent creates and edits, with version checks for deletion', async () => {
  const localDate = '2024-05-16';
  const range = '?from=2024-05-16&to=2024-05-17';
  const input = { localDate, weightKg: 83, notes: 'Synthetic note' };
  const key = crypto.randomUUID();
  const results = await Promise.all([create(input, key), create(input, key)]);
  const saved = await Promise.all(
    results.map(async (response) => {
      expect(response.status).toBe(201);
      const result = bodyResponseSchema.parse(await response.json());
      expect(result.meta.requestId).toBe(response.headers.get('X-Request-Id'));
      return result;
    }),
  );
  const first = saved[0]!.data;
  expect(first.version).toBe(1);
  expect(saved[1]!.data).toEqual(first);
  expect(saved.map((row) => row.meta.replayed).sort()).toEqual([false, true]);
  expect(await list(range)).toEqual([first]);
  expect((await create({ ...input, weightKg: 84 }, key)).status).toBe(409);

  const url = path + '/' + first.id;
  expect((await write(url, 'PUT', input)).status).toBe(428);
  const version = { 'If-Match': '"1"' };
  const edits = await Promise.all(
    [92, 93].map((waistCm) =>
      write(url, 'PUT', { localDate, waistCm }, version),
    ),
  );
  expect(edits.map((response) => response.status).sort()).toEqual([200, 412]);
  const winner = bodyResponseSchema.parse(
    await edits.find((response) => response.ok)!.json(),
  ).data;
  expect(winner).toMatchObject({
    id: first.id,
    version: 2,
    notes: null,
    weightKg: null,
  });
  expect((await write(url, 'DELETE')).status).toBe(428);
  expect((await write(url, 'DELETE', undefined, version)).status).toBe(412);
  const replay = bodyResponseSchema.parse(
    await (await create(input, key)).json(),
  );
  expect(replay.data).toEqual(first);
  expect(await list(range)).toEqual([winner]);
  expect(
    (await write(url, 'DELETE', undefined, { 'If-Match': '"2"' })).status,
  ).toBe(200);
  expect(await list(range)).toEqual([]);
});

it('rejects missing readings, invalid values, dates and unexpected fields', async () => {
  const base = { localDate: '2024-06-02', weightKg: 82 };
  for (const invalid of [
    { weightKg: null, notes: '82 kg' },
    { weightKg: '82' },
    { weightKg: 0 },
    { waistCm: -1 },
    { skeletalMuscleKg: 83 },
    { bodyFatPercent: 100 },
    { bodyFatMethod: 'bia' },
    { bodyFatPercent: 18, bodyFatMethod: 'unknown' },
    { localDate: '2023-02-29' },
    { localDate: '9999-12-31' },
    { localTime: '24:00' },
    { notes: 'x'.repeat(4001) },
    { version: 1 },
  ]) {
    expect((await create({ ...base, ...invalid })).status).toBe(422);
  }
  expect((await write(path, 'POST', base)).status).toBe(400);
  for (const range of [
    'from=2024-02-30',
    'from=2024-01-01&to=2025-01-02',
    'from=2024-06-02&to=2024-06-02',
  ])
    expect((await SELF.fetch(origin + path + '?' + range)).status).toBe(400);
  expect(await list('?from=2024-06-02&to=2024-06-03')).toEqual([]);
});

it('enforces measurement constraints in D1 even outside the API', async () => {
  const sql = binding.DB.prepare(
    `INSERT INTO body_measurements(id,local_date,weight_kg,skeletal_muscle_kg,body_fat_method,created_at,updated_at)
     VALUES (?,?,?,?,?,'2024-09-01T00:00:00Z','2024-09-01T00:00:00Z')`,
  );
  for (const row of [
    ['2024-09-01', null, null, null],
    ['2024-09-01', 90, 91, null],
    ['2024-09-01', 90, null, 'bia'],
    ['2024-09-31', 90, null, null],
  ])
    await expect(sql.bind(crypto.randomUUID(), ...row).run()).rejects.toThrow(
      /CHECK constraint failed/i,
    );
});

it('rejects cross-origin writes and Agent attempts to edit or delete', async () => {
  const input = { localDate: '2024-07-01', weightKg: 82 };
  expect(
    (
      await write(path, 'POST', input, {
        Origin: 'https://other.example',
        'Idempotency-Key': crypto.randomUUID(),
      })
    ).status,
  ).toBe(403);
  const { data } = bodyResponseSchema.parse(await (await create(input)).json());
  const url = '/api/agent/v1/body-measurements/' + data.id;
  for (const method of ['PUT', 'DELETE']) {
    expect(
      (await write(url, method, input, { 'If-Match': '"1"' })).status,
    ).toBe(405);
  }
  expect(await list('?from=2024-07-01&to=2024-07-02')).toEqual([data]);
});

it('requires explicit Agent opt-in to return measurement notes', async () => {
  const input = {
    localDate: '2024-10-03',
    bodyFatPercent: 16.5,
    notes: 'Synthetic measurement context',
  };
  const { data } = bodyResponseSchema.parse(await (await create(input)).json());
  const range = '?from=2024-10-03&to=2024-10-04';
  const query = origin + '/api/agent/v1/body-measurements' + range;
  for (const option of ['', '&includeNotes=false', '&includeNotes=true']) {
    const response = await SELF.fetch(query + option);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const result = await response.json();
    const include = option === '&includeNotes=true';
    expect(bodyListSchema.parse(result).data).toEqual([
      { ...data, notes: include ? input.notes : null },
    ]);
    if (!include) expect(JSON.stringify(result)).not.toContain(input.notes);
  }
  for (const invalid of ['', '1', 'TRUE', 'true&includeNotes=false'])
    expect((await SELF.fetch(query + '&includeNotes=' + invalid)).status).toBe(
      400,
    );
  expect(await list(range)).toEqual([data]);
});

it('rejects a dense range instead of silently truncating the trend', async () => {
  await binding.DB.prepare(
    `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2001)
     INSERT INTO body_measurements(id,local_date,weight_kg,created_at,updated_at,version)
     SELECT printf('00000000-0000-4000-8000-%012d',i),'2024-08-01',80,
            '2024-08-01T00:00:00Z','2024-08-01T00:00:00Z',1 FROM n`,
  ).run();
  const response = await SELF.fetch(
    origin + path + '?from=2024-08-01&to=2024-08-02',
  );
  expect(response.status).toBe(422);
});
