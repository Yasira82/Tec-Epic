import { ownDataRoutes } from './helpers/own-data';

const PRO = { data: { subscription: { plan: 'PRO', isActive: true, isExpired: false, status: 'ACTIVE', current_period_end: '2099-01-01T00:00:00Z' } } };
ownDataRoutes([
  { name: 'GET epic/projects', load: async () => (await import('@/app/api/bff/epic/projects/route')).GET, publicHalf: true },
  { name: 'POST epic/projects', method: 'POST', body: { type: 'startup', name: 'X' }, load: async () => (await import('@/app/api/bff/epic/projects/route')).POST },
  { name: 'POST epic/milestone', method: 'POST', body: { slug: 'p', title: 'M' }, load: async () => (await import('@/app/api/bff/epic/milestone/route')).POST },
  { name: 'PATCH epic/milestone', method: 'PATCH', body: { slug: 'p', index: 0, done: true }, load: async () => (await import('@/app/api/bff/epic/milestone/route')).PATCH },
  { name: 'POST epic/complete', method: 'POST', body: { slug: 'p' }, load: async () => (await import('@/app/api/bff/epic/complete/route')).POST },
  { name: 'GET epic/insights', load: async () => (await import('@/app/api/bff/epic/insights/route')).GET },
], (url) => (url.includes('/subscriptions/') ? PRO : { data: { projects: [{ slug: 'p', featured: false }], project: { slug: 'p' }, insights: {} } }));
