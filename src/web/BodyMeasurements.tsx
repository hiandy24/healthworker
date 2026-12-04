import { useState } from 'react';
import {
  Button,
  Group,
  Modal,
  NativeSelect,
  NumberInput,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useMediaQuery } from '@mantine/hooks';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import {
  bodyDeleteSchema,
  bodyInputSchema,
  bodyListSchema,
  bodyResponseSchema,
  type BodyInput,
  type BodyMeasurement,
} from '../shared/body';
import { LIMITS, localDateSchema } from '../shared/contracts';
import { api, versionHeaders } from './lib';
import { confirmAction } from './confirm';
import { ErrorNotice } from './ErrorNotice';
import { NavigationGuard } from './NavigationGuard';
import { Chart } from './Stats';

const path = '/body-measurements';
const metrics = {
  weightKg: ['体重', 'kg'],
  bodyFatPercent: ['体脂率', '%'],
  waistCm: ['腰围', 'cm'],
  skeletalMuscleKg: ['骨骼肌量', 'kg'],
} as const;
type Metric = keyof typeof metrics;
const fields = Object.keys(metrics) as Metric[];
const methods = {
  bia: '生物电阻抗（BIA）',
  dxa: '双能 X 射线（DXA）',
  skinfold: '皮褶测量',
  other: '其他方法',
} satisfies Record<NonNullable<BodyInput['bodyFatMethod']>, string>;

const label = (field: Metric) => `${metrics[field][0]}（${metrics[field][1]}）`;
const today = () => dayjs().format('YYYY-MM-DD');
const stamp = (row: BodyMeasurement) =>
  [row.localDate, row.localTime].filter(Boolean).join(' ');
function details(row: BodyMeasurement) {
  return fields
    .filter((key) => row[key] !== null)
    .map((key) => {
      const [title, unit] = metrics[key];
      const method =
        key === 'bodyFatPercent' && row.bodyFatMethod
          ? ' · ' + methods[row.bodyFatMethod]
          : '';
      return `${title} ${row[key]} ${unit}${method}`;
    });
}

function Editor({
  existing,
  close,
  saved,
}: {
  existing: BodyMeasurement | null;
  close: () => void;
  saved: (row: BodyMeasurement) => void;
}) {
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [key] = useState(() => crypto.randomUUID());
  const [more, setMore] = useState(!!existing);
  const form = useForm<BodyInput>({
    initialValues: {
      localDate: existing?.localDate ?? today(),
      localTime: existing?.localTime ?? null,
      weightKg: existing?.weightKg ?? null,
      bodyFatPercent: existing?.bodyFatPercent ?? null,
      waistCm: existing?.waistCm ?? null,
      skeletalMuscleKg: existing?.skeletalMuscleKg ?? null,
      bodyFatMethod: existing?.bodyFatMethod ?? null,
      notes: existing?.notes ?? null,
    },
    validate(values) {
      const parsed = bodyInputSchema.safeParse(values);
      return parsed.success
        ? {}
        : Object.fromEntries(
            parsed.error.issues.map((i) => [
              String(i.path[0] ?? 'weightKg'),
              i.message,
            ]),
          );
    },
  });
  const save = useMutation({
    mutationFn: (values: BodyInput) =>
      api(existing ? path + '/' + existing.id : path, bodyResponseSchema, {
        method: existing ? 'PUT' : 'POST',
        headers: existing
          ? versionHeaders(existing.version)
          : { 'Idempotency-Key': key },
        body: JSON.stringify(bodyInputSchema.parse(values)),
      }),
    onSuccess: (result) => saved(result.data),
  });
  async function dismiss() {
    if (save.isPending) return;
    if (
      !form.isDirty() ||
      (await confirmAction('关闭后会丢弃当前输入。确定关闭吗？'))
    )
      close();
  }
  function numberField(field: Metric) {
    return (
      <NumberInput
        label={label(field)}
        size="md"
        inputMode="decimal"
        hideControls
        clampBehavior="none"
        value={form.values[field] ?? ''}
        error={form.errors[field]}
        onChange={(value) => {
          form.setFieldValue(field, value === '' ? null : Number(value));
          if (field === 'bodyFatPercent' && value === '')
            form.setFieldValue('bodyFatMethod', null);
        }}
      />
    );
  }
  return (
    <Modal
      opened
      fullScreen={mobile ?? false}
      onClose={dismiss}
      title={existing ? '编辑测量' : '新增测量'}
      closeButtonProps={{ 'aria-label': '关闭' }}
    >
      <NavigationGuard enabled={form.isDirty() || save.isPending} />
      <form
        onSubmit={form.onSubmit(
          (values) => save.mutate(values),
          () => setMore(true),
        )}
      >
        <fieldset disabled={save.isPending} className="editor-fieldset">
          <Stack pb="lg">
            <Text size="sm" c="dimmed">
              至少填写一项测量值，其余可留空。
            </Text>
            {numberField('weightKg')}
            <TextInput
              type="date"
              min="1900-01-01"
              max="9999-12-30"
              size="md"
              required
              label="测量日期"
              {...form.getInputProps('localDate')}
            />
            <Button
              type="button"
              variant="light"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              {more ? '收起选填项' : '添加体脂、腰围等选填项'}
            </Button>
            {more && (
              <>
                <TextInput
                  type="time"
                  size="md"
                  label="测量时间"
                  value={form.values.localTime ?? ''}
                  error={form.errors.localTime}
                  onChange={(e) =>
                    form.setFieldValue(
                      'localTime',
                      e.currentTarget.value || null,
                    )
                  }
                />
                {numberField('bodyFatPercent')}
                {form.values.bodyFatPercent !== null && (
                  <NativeSelect
                    label="体脂测量方法"
                    size="md"
                    data={[
                      { label: '未填写', value: '' },
                      ...Object.entries(methods).map(([value, label]) => ({
                        label,
                        value,
                      })),
                    ]}
                    value={form.values.bodyFatMethod ?? ''}
                    error={form.errors.bodyFatMethod}
                    onChange={(e) =>
                      form.setFieldValue(
                        'bodyFatMethod',
                        (e.currentTarget.value ||
                          null) as BodyInput['bodyFatMethod'],
                      )
                    }
                  />
                )}
                {numberField('waistCm')}
                {numberField('skeletalMuscleKg')}
                <Textarea
                  label="备注"
                  size="md"
                  placeholder="例如晨起空腹、设备型号"
                  maxLength={LIMITS.notes}
                  value={form.values.notes ?? ''}
                  error={form.errors.notes}
                  onChange={(e) =>
                    form.setFieldValue('notes', e.currentTarget.value || null)
                  }
                />
              </>
            )}
            <ErrorNotice error={save.error} />
            <Button type="submit" size="md" loading={save.isPending}>
              保存记录
            </Button>
          </Stack>
        </fieldset>
      </form>
    </Modal>
  );
}

function History({
  rows,
  edit,
}: {
  rows: BodyMeasurement[];
  edit: (row: BodyMeasurement) => void;
}) {
  const [shown, setShown] = useState<number>(LIMITS.pageSize);
  const client = useQueryClient();
  const deletion = useMutation({
    mutationFn: (row: BodyMeasurement) =>
      api(path + '/' + row.id, bodyDeleteSchema, {
        method: 'DELETE',
        headers: versionHeaders(row.version),
      }),
    onSettled: () => client.invalidateQueries({ queryKey: [path] }),
  });
  return (
    <Stack gap="sm">
      <Title order={2} size="h3">
        测量记录 · {rows.length} 次
      </Title>
      <ErrorNotice error={deletion.error} />
      {rows.slice(0, shown).map((row) => (
        <Paper key={row.id} withBorder p="md">
          <Group justify="space-between" gap="xs">
            <Text fw={600}>{stamp(row)}</Text>
            <Group gap={0}>
              <Button variant="subtle" px="xs" onClick={() => edit(row)}>
                编辑
              </Button>
              <Button
                variant="subtle"
                color="red"
                px="xs"
                disabled={deletion.isPending}
                onClick={async () => {
                  if (
                    await confirmAction(
                      `删除 ${stamp(row)} 的记录（${details(row).join('、')}）？此操作无法撤销。`,
                    )
                  )
                    deletion.mutate(row);
                }}
              >
                删除
              </Button>
            </Group>
          </Group>
          <Group gap="sm">
            {details(row).map((value) => (
              <Text key={value}>{value}</Text>
            ))}
          </Group>
          {row.notes && (
            <Text
              mt="xs"
              size="sm"
              c="dimmed"
              style={{ whiteSpace: 'pre-wrap' }}
            >
              {row.notes}
            </Text>
          )}
        </Paper>
      ))}
      {rows.length > shown && (
        <Button
          variant="light"
          onClick={() => setShown(shown + LIMITS.pageSize)}
        >
          加载更多记录
        </Button>
      )}
    </Stack>
  );
}

export default function BodyMeasurements() {
  const client = useQueryClient();
  const [editor, setEditor] = useState<BodyMeasurement | 'new' | null>(null);
  const [metric, setMetric] = useState<Metric>('weightKg');
  const [end, setEnd] = useState(today);
  const [days, setDays] = useState(28);
  const from = dayjs(end)
    .subtract(days - 1, 'day')
    .format('YYYY-MM-DD');
  const to = dayjs(end).add(1, 'day').format('YYYY-MM-DD');
  const valid =
    localDateSchema.safeParse(end).success &&
    localDateSchema.safeParse(to).success;
  const start = from < '1900-01-01' ? '1900-01-01' : from;
  const list = useQuery({
    queryKey: [path, start, to],
    queryFn: () => api(`${path}?from=${start}&to=${to}`, bodyListSchema),
    enabled: valid,
  });
  const rows = list.data?.data;
  const measured = rows?.filter((row) => row[metric] !== null) ?? [];
  const recent = measured[0];
  function close() {
    setEditor(null);
    void client.invalidateQueries({ queryKey: [path] });
  }
  return (
    <Stack>
      <Group justify="space-between" gap="sm">
        <Title order={1} size="h2">
          身体测量
        </Title>
        <Button
          leftSection={<IconPlus size={18} />}
          onClick={() => setEditor('new')}
        >
          新增测量
        </Button>
      </Group>
      <Group align="start" gap="xs">
        <NativeSelect
          label="查看指标"
          style={{ flex: '2 1 10.75rem' }}
          size="md"
          value={metric}
          onChange={(e) => setMetric(e.currentTarget.value as Metric)}
          data={fields.map((key) => ({ value: key, label: label(key) }))}
        />
        <NativeSelect
          label="回看范围"
          style={{ flex: '1 1 6.5rem' }}
          size="md"
          data={[1, 7, 28, 90, 365].map((n) => ({
            value: String(n),
            label: n + ' 天',
          }))}
          value={days}
          onChange={(e) => setDays(Number(e.currentTarget.value))}
        />
        <TextInput
          label="截止日期（含当天）"
          style={{ flex: '2 1 12rem' }}
          type="date"
          min="1900-01-01"
          max="9999-12-30"
          size="md"
          value={end}
          onChange={(e) => setEnd(e.currentTarget.value)}
          error={!valid && '请选择有效日期'}
        />
      </Group>
      <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      {list.isLoading && <Text role="status">正在读取测量记录…</Text>}
      {rows && valid && (
        <>
          <Text size="sm" c="dimmed">
            {start} 至 {end} · {metrics[metric][0]} {measured.length} 次
          </Text>
          {recent ? (
            <>
              <Chart
                autoScale
                header={
                  <>
                    <Text size="sm">
                      区间最近{metrics[metric][0]} · {stamp(recent)}
                    </Text>
                    <Text fw={700} fz="1.65rem" mb="sm">
                      {recent[metric]} {metrics[metric][1]}
                    </Text>
                  </>
                }
                label={label(metric)}
                field={metric}
                data={[...rows].reverse().map((row) => ({
                  localDate: stamp(row).slice(5),
                  [metric]: row[metric],
                }))}
              />
              <Text size="sm" c="dimmed">
                横轴按记录等距排列。同日缺少时间时，显示顺序不代表测量先后。
                {metric === 'bodyFatPercent' && '对比前请核对测量方法。'}
              </Text>
            </>
          ) : (
            <Paper p="md" withBorder>
              <Text>
                {rows.length
                  ? `所选日期内未记录${metrics[metric][0]}，可以切换指标。`
                  : '这段时间没有记录。点击「新增测量」或调整日期范围。'}
              </Text>
            </Paper>
          )}
          {rows.length > 0 && (
            <History key={start + to} rows={rows} edit={setEditor} />
          )}
        </>
      )}
      {editor !== null && (
        <Editor
          existing={editor === 'new' ? null : editor}
          close={close}
          saved={(row) => {
            if (!valid || row.localDate < start || row.localDate >= to)
              setEnd(row.localDate);
            if (row[metric] === null)
              setMetric(fields.find((key) => row[key] !== null)!);
            close();
          }}
        />
      )}
    </Stack>
  );
}
