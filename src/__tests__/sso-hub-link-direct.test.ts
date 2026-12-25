// @vitest-environment node
// (jsdom refuses the `cookie` and `referer` request headers this test is about)
/**
 * A Hub link opened in Pi Browser goes straight to the app page.
 *
 * On the owner's phone (24 and 25 Dec 2026) the payment hung when the first page of the new
 * tab was the «Signing you in…» page, and passed when it was a plain redirect to /app. So a
 * Hub link never starts a Pi Browser tab on that page. Every other way in keeps it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
vi.mock('../lib/sso-once', () => ({ firstUse: vi.fn(async () => 'first') }));
import { firstUse } from '../lib/sso-once';
import { GET } from '../app/api/auth/sso-callback/route';

const SECRET = 'sso-secret-for-tests-at-least-32-chars!!';
const ORIGIN = readFileSync(join(process.cwd(), 'src/app/api/auth/sso-callback/route.ts'), 'utf8')
  .match(/ALLOWED_AUDIENCES = \[[\s\S]*?'(https:\/\/[^']+)'/)?.[1] as string;
const PI_BROWSER = 'Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 PiBrowser/1.10';
const CHROME     = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

let saved: string | undefined;
let lines: string[];
beforeEach(() => {
  saved = process.env.SSO_SECRET; process.env.SSO_SECRET = SECRET;
  lines = [];
  vi.spyOn(console, 'log').mockImplementation((l: unknown) => { lines.push(String(l)); });
  vi.mocked(firstUse).mockClear();
});
afterEach(() => { process.env.SSO_SECRET = saved; vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const key = new TextEncoder().encode(SECRET);
const ssoToken = (claims: Record<string, unknown> = {}) =>
  new SignJWT({ accessToken: 'tec-at-secret', user: { id: 'u1', piUsername: 'pioneer' }, ...claims })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer('tec.pi').setAudience(ORIGIN)
    .setJti(crypto.randomUUID()).setIssuedAt().setExpirationTime('5m').sign(key);
/** A session cookie of one account; its own secret and expiry do not matter to the choice. */
const cookieOf = (sub: string, exp = '1h') =>
  new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime(exp).sign(new TextEncoder().encode('another-secret-another-secret-32ch'));

const land = async (opts: { claims?: Record<string, unknown>; ua?: string; referer?: string; cookie?: string; redirect?: string; token?: string } = {}) => {
  const u = new URL('/api/auth/sso-callback', ORIGIN);
  u.searchParams.set('token', opts.token ?? await ssoToken(opts.claims));
  u.searchParams.set('redirect', opts.redirect ?? '/app?q=1');
  const headers: Record<string, string> = { 'user-agent': opts.ua ?? PI_BROWSER };
  if (opts.referer) headers.referer = opts.referer;
  if (opts.cookie)  headers.cookie  = opts.cookie;
  return GET(new NextRequest(u, { headers }));
};
const direct = (res: Response) => {
  expect(res.status).toBe(307);
  expect(res.headers.get('set-cookie')).toBeNull(); // C-123 LAW 2
  expect(res.headers.get('cache-control')).toBe('no-store');
  const loc = new URL(res.headers.get('location') as string);
  expect(loc.origin).toBe(ORIGIN);
  return loc.pathname + loc.search;
};
const page = async (res: Response) => {
  expect(res.status).toBe(200);
  expect(res.headers.get('set-cookie')).toContain('tec_access_token=');
};
const landed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.msg === 'auth.sso_callback_landed');

describe('a Hub link in Pi Browser', () => {
  it('goes straight to the page it was going to, with no page of its own first', async () => {
    expect(direct(await land())).toBe('/app?q=1');
  });

  it('still spends the one-time token', async () => {
    const t = await ssoToken();
    direct(await land({ token: t }));
    expect(firstUse).toHaveBeenCalledTimes(1);
    direct(await land({ token: t })); // already used here: carries on, asks nobody
    expect(firstUse).toHaveBeenCalledTimes(1);
  });

  it('goes straight there with a saved session of the SAME account, expired or not', async () => {
    direct(await land({ cookie: `tec_access_token=${await cookieOf('u1')}` }));
    direct(await land({ cookie: `tec_access_token=${await cookieOf('u1', '-1h')}; tec_refresh_token=${await cookieOf('u1')}` }));
    direct(await land({ cookie: `tec_refresh_token=${await cookieOf('u1')}` }));
  });

  it('never leaves the origin', async () => {
    for (const bad of ['//evil.example', 'https://evil.example']) expect(direct(await land({ redirect: bad }))).toBe('/app');
  });
});

describe('every other way in keeps the page that sets the cookies', () => {
  it("another account's session saved here is replaced, never shown", async () => {
    await page(await land({ cookie: `tec_access_token=${await cookieOf('someone-else')}` }));
    await page(await land({ cookie: `tec_refresh_token=${await cookieOf('someone-else')}` }));
    await page(await land({ cookie: `tec_access_token=${await cookieOf('u1')}; tec_refresh_token=${await cookieOf('someone-else')}` }));
    await page(await land({ cookie: 'tec_access_token=not-a-token' }));
  });

  it("the app's own Pi sign-in, also when auth-service gave no refresh token", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ tokens: { accessToken: 'tec-at' }, user: { id: 'u1' } })));
    vi.stubEnv('API_GATEWAY_URL', 'https://gw.example');
    vi.resetModules();
    const { POST } = await import('../app/api/auth/pi-login/route');
    const res = await POST(new NextRequest(new URL('/api/auth/pi-login', ORIGIN), { method: 'POST', body: JSON.stringify({ accessToken: 'pi' }) }));
    const { ssoToken: own } = await res.json() as { ssoToken: string };
    await page(await land({ token: own }));
    await page(await land({ claims: { refreshToken: 'own-refresh' } }));
  });

  it('a return from the Hub in the same tab (it names the page it came from)', async () => {
    await page(await land({ referer: 'https://tec-app-frontend.vercel.app/' }));
  });

  it('a browser that is not Pi Browser', async () => {
    await page(await land({ ua: CHROME }));
  });
});

describe('the log line', () => {
  it('says which way the visit went, and nothing about who', async () => {
    await land();
    await land({ ua: CHROME });
    await land({ referer: 'https://tec-app-frontend.vercel.app/' });
    await land({ claims: { refreshToken: 'own-refresh' } });
    await land({ cookie: `tec_access_token=${await cookieOf('someone-else')}` });
    expect(landed().map((l) => [l.way, l.why])).toEqual([
      ['direct', 'hub_link'], ['page', 'not_pi_browser'], ['page', 'came_from_a_page'],
      ['page', 'own_sign_in'], ['page', 'other_session'],
    ]);
    for (const l of landed()) expect(Object.keys(l).sort()).toEqual(['level', 'msg', 'time', 'way', 'why']);
    expect(lines.join('\n')).not.toMatch(/tec-at-secret|pioneer|u1|someone-else|eyJ/);
  });
});
