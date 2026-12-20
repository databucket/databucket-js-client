import { describe, expect, it } from 'vitest';
import { Databucket, DatabucketError, TOKEN_EXPIRES_HEADER } from '../../src/index.js';

/** A server answering with the end of the API token (Databucket 4.3.0+) or refusing it. */
const client = (status: number, expires: string | undefined, warnings: Date[]) => {
  const seen: string[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    seen.push((init.headers as Record<string, string>).Authorization ?? '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (expires) headers[TOKEN_EXPIRES_HEADER] = expires;
    const body = status === 200 ? { keyword: 'k', jobs: [] } : { message: 'Unauthorized' };
    return new Response(JSON.stringify(body), { status, headers });
  }) as unknown as typeof globalThis.fetch;
  const databucket = new Databucket({
    url: 'http://databucket.test',
    token: 'dbk_secret',
    fetch,
    onTokenExpiring: (at) => warnings.push(at),
  });
  return { databucket, seen };
};

describe('API token', () => {
  it('sends the token and reads when it expires, warning once when it is soon', async () => {
    const end = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const warnings: Date[] = [];
    const { databucket, seen } = client(200, end.toISOString(), warnings);

    expect(databucket.tokenExpiresAt()).toBeUndefined();
    await databucket.runJobs('k', { preview: true });
    await databucket.runJobs('k', { preview: true });

    expect(seen[0]).toBe('Bearer dbk_secret');
    expect(databucket.tokenExpiresAt()?.getTime()).toBe(end.getTime());
    expect(warnings.map((d) => d.getTime())).toEqual([end.getTime()]);
  });

  it('does not warn about a token far from its end', async () => {
    const warnings: Date[] = [];
    const { databucket } = client(200, new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(), warnings);

    await databucket.runJobs('k', { preview: true });

    expect(warnings).toEqual([]);
  });

  it('says why a token is refused', async () => {
    const { databucket } = client(401, undefined, []);

    const error = await databucket.runJobs('k').catch((e) => e);

    expect(error).toBeInstanceOf(DatabucketError);
    expect((error as DatabucketError).status).toBe(401);
    expect((error as DatabucketError).message).toContain('API token expired or was revoked');
  });
});
