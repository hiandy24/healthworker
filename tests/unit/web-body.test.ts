// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BodyMeasurements from '../../src/web/BodyMeasurements';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps the same key and weight-only payload after a network error', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const posts: RequestInit[] = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (init.method === 'POST') {
      posts.push(init);
      throw new TypeError('synthetic network error');
    }
    const params = new URL(path, 'https://example.org').searchParams;
    return Response.json({
      data: [],
      meta: {
        requestId: 'test',
        from: params.get('from'),
        to: params.get('to'),
      },
    });
  });
  render(
    createElement(
      MantineProvider,
      {},
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(BodyMeasurements),
      ),
    ),
  );
  expect(await screen.findByText(/这段时间没有记录/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '新增测量' }));
  const weight = await screen.findByLabelText('体重（kg）');
  fireEvent.change(weight, { target: { value: '65.25' } });
  const save = screen.getByRole('button', { name: '保存记录' });
  fireEvent.click(save);
  await screen.findByText(/网络中断/);
  expect((weight as HTMLInputElement).value).toBe('65.25');
  fireEvent.click(save);
  await waitFor(() => expect(posts).toHaveLength(2));
  const key = new Headers(posts[0]!.headers).get('Idempotency-Key');
  expect(key).toBeTruthy();
  expect(new Headers(posts[1]!.headers).get('Idempotency-Key')).toEqual(key);
  expect(posts[0]!.body).toEqual(posts[1]!.body);
  expect(JSON.parse(String(posts[0]!.body))).toMatchObject({
    weightKg: 65.25,
    localTime: null,
    bodyFatPercent: null,
    waistCm: null,
    skeletalMuscleKg: null,
  });
});
