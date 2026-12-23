import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gateway, KEY, nameCookie, SECRET, tokenFor } from './helpers/signed-in';
import { ACCESS_COOKIE } from '@/lib/session-refresh';

const cookies: Record<string, string> = {};
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (n in cookies ? { name: n, value: cookies[n]! } : undefined) }) }));

const visit = async (token: string | undefined, name: string) => {
  for (const k of Object.keys(cookies)) delete cookies[k];
  if (token) cookies[ACCESS_COOKIE] = token;
  cookies.tec_user = nameCookie(name);
};
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('API_GATEWAY_URL', 'https://gateway.example');
  vi.stubEnv('INTERNAL_SECRET', KEY);
  vi.stubEnv('JWT_SECRET', SECRET);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Only the owner's page asks Zone about the project, so that call says who the page took for the owner.
const askedZone = async () => {
  const g = gateway((url) => ({ data: url.includes('/zone/') ? { submissions: [] } : { project: { slug: 'p', name: 'P', owner: 'alice', type: 'startup', status: 'DRAFT', milestones: [] } } }), []);
  vi.stubGlobal('fetch', g.fetch);
  await (await import('@/app/project/[id]/page')).default({ params: Promise.resolve({ id: 'p' }) }).catch(() => undefined);
  return g.served.some((c) => c.url.includes('/zone/my/submissions'));
};

it('the owner is the person in the session', async () => {
  await visit(await tokenFor('alice'), 'alice');
  expect(await askedZone()).toBe(true);
});

it('the name cookie does not make a visitor the owner', async () => {
  await visit(await tokenFor('mallory'), 'alice');
  expect(await askedZone()).toBe(false);
});
