import type { NextRequest } from 'next/server';
import { decodeJwt } from 'jose';
import { looksLikePiBrowser } from '@/lib/pi/pi-browser';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session-refresh';

/**
 * Which way a good sign-in token enters the app.
 *
 *   'direct' → a plain redirect to the app page. No cookie is set (C-123 LAW 2: Pi Browser drops
 *              them on a 3xx); a visitor with no saved session is signed in there by the app's own
 *              Pi handshake (lib/pi/self-sign-in.ts).
 *   'page'   → the «Signing you in…» page, which sets the cookies and then moves on.
 *
 * Why 'direct' exists: on the owner's phone (24 and 25 Dec 2026) Pi did not answer in a new tab
 * whose FIRST page was the «Signing you in…» page, so the payment hung; when the first page was
 * the app itself, it paid. Why Pi stays silent there is not known. So only that case is direct:
 * a Hub link, in Pi Browser, opening a tab of its own.
 */
export type LandingWay =
  | { way: 'direct'; why: 'hub_link' }
  | { way: 'page';   why: 'own_sign_in' | 'not_pi_browser' | 'came_from_a_page' | 'other_session' };

/** The account a saved cookie is for. Read, not verified: it only picks the way in, never who is
 *  signed in, and a cookie that cannot be read counts as someone else's. */
const accountOf = (token: string): string | null => {
  try { return decodeJwt(token).sub ?? null; } catch { return null; }
};

export function landingWay(req: NextRequest, token: { own: boolean; userId: string }): LandingWay {
  // The app's own Pi sign-in ends on the page: that is where its cookies are set.
  if (token.own) return { way: 'page', why: 'own_sign_in' };
  // Nowhere else can the app sign the visitor in by itself.
  if (!looksLikePiBrowser(req.headers.get('user-agent') ?? '', undefined)) return { way: 'page', why: 'not_pi_browser' };
  // The Hub's app links open a new tab and send no Referer. One that names a page is a visitor
  // coming back in the same tab, from the app's "sign in with the Hub" button.
  if (req.headers.get('referer')) return { way: 'page', why: 'came_from_a_page' };
  // A session saved here for another account must be replaced, and only the page can do that.
  const saved = [ACCESS_COOKIE, REFRESH_COOKIE]
    .map((name) => req.cookies.get(name)?.value)
    .filter((v): v is string => Boolean(v));
  if (saved.some((t) => accountOf(t) !== token.userId)) return { way: 'page', why: 'other_session' };
  return { way: 'direct', why: 'hub_link' };
}
