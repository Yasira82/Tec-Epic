import { NextRequest, NextResponse } from 'next/server';
import { resolveInsights, resolveProStatus } from '@/lib/epic/server';
import { verifiedSession } from '@/lib/auth/verified-session';

// GET /api/bff/epic/insights — Epic Pro "Portfolio Insights" (C-125). An aggregate of
// the caller's OWN projects (a founder dashboard). Identity is the `tec_user` session
// cookie server-side — NEVER a query param or body (P6). The aggregate is gated behind
// the caller's LIVE subscription (P5 — Epic never stores billing); a non-Pro gets
// `{ pro: false }` so the UI can show a teaser. Honest empty state on no session.
export async function GET(req: NextRequest) {
  const who = await verifiedSession(req.cookies);
  if (!who?.username) return NextResponse.json({ pro: false, insights: null }, { status: 401 });

  const token = who.token;
  const isPro = await resolveProStatus(token);
  if (!isPro) return NextResponse.json({ pro: false, insights: null }, { headers: { 'Cache-Control': 'private, max-age=15' } });

  const insights = await resolveInsights(who);
  return NextResponse.json({ pro: true, insights }, { headers: { 'Cache-Control': 'private, max-age=30' } });
}
