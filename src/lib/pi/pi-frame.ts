'use client';

// Is this tab the one Pi Browser forgot to put in its own frame?
//
// Pi Browser opens a Hub link as a whole tab and, 3 to 5 seconds later, loads it again inside its frame. On the owner's
// phone (25 Dec 2026, Vercel logs) Pi answered on every open where the frame came (5) and on none where it did not (3).
// Why the frame sometimes never comes is not known, and Pi Browser has no refresh button. So the app opens its page
// again by itself, once (components/pi/PiFrameGuard.tsx), and a payment tap that Pi leaves without an answer says what
// to do instead of waiting 90 seconds (lib/pi-payment.ts).

import { looksLikePiBrowser } from './pi-browser';
import { piSession } from './pi-session';

const REOPENED_KEY = '__tec_frame_reopen';

/** The frame came 3.2 to 4.6 seconds after the open on the phone; this leaves it room. */
export const REOPEN_AFTER_MS = 8_000;
/** How long a payment tap waits for Pi's answer in such a tab. */
export const SILENT_AFTER_MS = 20_000;

/**
 * True only for a tab opened through a signed link, in Pi Browser, that is not in a frame and where Pi has not answered.
 * A tab Pi already signed in (lib/pi/self-sign-in.ts) and a Hub-owned session (ADR-007) are left alone.
 */
export function outsidePiFrame(): boolean {
  if (typeof window === 'undefined' || window.self !== window.top) return false;
  if ((window as unknown as { __TEC_PI_FOREIGN_SESSION?: boolean }).__TEC_PI_FOREIGN_SESSION === true) return false;
  if (!looksLikePiBrowser() || piSession.isAuthenticated) return false;
  try {
    return sessionStorage.getItem('__tec_handoff_entry') === '1' && !sessionStorage.getItem('__tec_self_signin');
  } catch { return false; }
}

let paying = 0;
/** A payment is running: the page must not be opened again under it. Returns the function that ends it. */
export function holdPage(): () => void {
  paying += 1;
  let held = true;
  return () => { if (held) { held = false; paying -= 1; } };
}

const isTyping = (): boolean => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');

/**
 * Open this page again, at most once in this tab. Through the sign-in landing without a token, which only redirects
 * back here and writes one log line, so the logs show the second open and whether the frame came after it.
 */
export function reopenOnce(): boolean {
  if (paying > 0 || isTyping() || !outsidePiFrame()) return false;
  try {
    if (sessionStorage.getItem(REOPENED_KEY)) return false;
    sessionStorage.setItem(REOPENED_KEY, '1');
  } catch { return false; }   // nothing to remember it by: it could loop, so it does not start
  const here = window.location.pathname + window.location.search;
  window.location.replace(`/api/auth/sso-callback?redirect=${encodeURIComponent(here)}`);
  return true;
}

export const openAgainMessage = (): string =>
  document.documentElement.lang.toLowerCase().startsWith('ar')
    ? 'Pi ماردّش في الصفحة دي، ومفيش حاجة اتدفعت. اقفل التطبيق وافتحه تاني من الـ Hub.'
    : 'Pi did not answer on this page, and nothing was paid. Close this app and open it again from the Hub.';
