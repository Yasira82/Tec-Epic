// @vitest-environment node
/**
 * Every landing says how the browser opened it: inside a frame, or as the whole tab.
 *
 * On the owner's phone (25 Dec 2026) Pi answered the sign-in handshake on the opens where the app
 * page sat in a frame, and stayed silent on the opens where it was the whole tab. A landing that
 * worked wrote no log line at all, so the silent opens could not be told apart afterwards.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
vi.mock('../lib/sso-once', () => ({ firstUse: vi.fn(async () => 'first') }));
import { GET } from '../app/api/auth/sso-callback/route';

const SECRET = 'sso-secret-for-tests-at-least-32-chars!!';
const ORIGIN = 'https://tec-epic.vercel.app';

let saved: string | undefined;
let lines: string[];
beforeEach(() => {
  saved = process.env.SSO_SECRET;
  process.env.SSO_SECRET = SECRET;
  lines = [];
  const keep = (line: unknown) => { lines.push(String(line)); };
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'warn').mockImplementation(keep);
});
afterEach(() => { process.env.SSO_SECRET = saved; vi.restoreAllMocks(); });

const token = () => new SignJWT({ accessToken: 'tec-at', user: { id: 'u1' } })
  .setProtectedHeader({ alg: 'HS256' }).setIssuer('tec.pi').setAudience(ORIGIN)
  .setJti(crypto.randomUUID()).setIssuedAt().setExpirationTime('5m')
  .sign(new TextEncoder().encode(SECRET));

const land = (t: string, dest?: string) => GET(new NextRequest(
  `${ORIGIN}/api/auth/sso-callback?token=${t}`,
  { headers: dest === undefined ? {} : { 'sec-fetch-dest': dest } },
));
const logged = (msg: string) => lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.msg === msg);

describe('sso-callback log: how the tab was opened', () => {
  it.each([['document', 'whole_tab'], ['iframe', 'frame'], [undefined, 'unknown'], ['<b>x', 'unknown']])(
    'a good token opened as %s is logged as %s', async (dest, opened) => {
      expect((await land(await token(), dest)).status).toBe(200);
      expect(logged('auth.sso_callback_landed')).toMatchObject([{ level: 'info', opened }]);
    });

  it('a link asked for a second time says it too', async () => {
    const t = await token();
    await land(t, 'document');
    expect((await land(t, 'iframe')).status).toBe(307);
    expect(logged('auth.sso_callback_unusable')).toMatchObject([{ reason: 'replayed', opened: 'frame' }]);
  });

  it('the token and the account never reach the log', async () => {
    const t = await token();
    await land(t, 'document');
    await land(t, 'document');
    expect(lines).toHaveLength(2);
    expect(lines.join('\n')).not.toMatch(new RegExp(`${t}|tec-at|u1`));
  });
});
