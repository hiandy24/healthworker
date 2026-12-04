export class WriteError extends Error {
  constructor(
    public status: 400 | 404 | 409 | 412 | 422 | 428,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const fail = (
  status: WriteError['status'],
  code: string,
  message: string,
): never => {
  throw new WriteError(status, code, message);
};
export function versionHeader(match: string | undefined): number {
  if (!match) return fail(428, 'VERSION_REQUIRED', '请提供 If-Match 版本');
  const value = Number(match.slice(1, -1));
  if (
    !/^"[1-9]\d*"$/.test(match) ||
    !Number.isSafeInteger(value) ||
    value >= Number.MAX_SAFE_INTEGER
  )
    return fail(400, 'INVALID_VERSION', '版本格式无效');
  return value;
}
export async function hashInput(input: unknown) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify(input)),
      ),
    ),
  )
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
}
