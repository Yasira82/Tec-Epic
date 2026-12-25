/**
 * A tab opened from the Hub that Pi Browser never puts in its own frame.
 *
 * Owner's phone, 25 Dec 2026 (Vercel logs): Pi Browser opens the link as a whole tab, and 3 to 5 seconds later loads it
 * again inside its frame. Pi answered on all five opens where that happened, and on none of the three where it did not:
 * the payment waited for 90 seconds. There is no refresh button in Pi Browser. So the app opens itself again, once, and
 * if Pi stays silent the payment says what to do.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import {
  outsidePiFrame, reopenOnce, openAgainMessage, REOPEN_AFTER_MS, SILENT_AFTER_MS,
} from '../lib/pi/pi-frame';
import { PiFrameGuard } from '../components/pi/PiFrameGuard';
import { createU2APayment } from '../lib/pi-payment';
import { piSession } from '../lib/pi/pi-session';

const UA = navigator.userAgent;
const setUa = (v: string) => Object.defineProperty(navigator, 'userAgent', { value: v, configurable: true });
const setTop = (v: unknown) => Object.defineProperty(window, 'top', { value: v, configurable: true });
type W = { Pi?: unknown; __TEC_PI_FOREIGN_SESSION?: boolean };
const w = window as unknown as W;
let replace: ReturnType<typeof vi.fn>;
let createPayment: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  sessionStorage.setItem('__tec_handoff_entry', '1');
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
  setUa('Mozilla/5.0 (Linux; Android 14; wv) PiBrowser');
  setTop(window.self);
  replace = vi.fn();
  vi.spyOn(window.location, 'replace').mockImplementation(replace as unknown as (url: string | URL) => void);
  createPayment = vi.fn();
  w.Pi = { init: vi.fn(), authenticate: vi.fn(() => new Promise(() => undefined)), createPayment };
  piSession.reset();
});
afterEach(() => {
  vi.useRealTimers(); vi.restoreAllMocks(); setUa(UA); setTop(window.self);
  delete w.Pi; delete w.__TEC_PI_FOREIGN_SESSION;
});

describe('outsidePiFrame', () => {
  it('yes: a whole tab, in Pi Browser, opened by a signed link', () => { expect(outsidePiFrame()).toBe(true); });
  it('no: inside a frame', () => { setTop({}); expect(outsidePiFrame()).toBe(false); });
  it('no: an ordinary browser', () => { setUa('Mozilla/5.0 Chrome/130'); expect(outsidePiFrame()).toBe(false); });
  it('no: not opened by a signed link', () => { sessionStorage.clear(); expect(outsidePiFrame()).toBe(false); });
  it('no: Pi already signed this tab in', () => {
    sessionStorage.setItem('__tec_self_signin', '1'); expect(outsidePiFrame()).toBe(false);
  });
  it('no: Pi has answered on this page', () => { piSession.markAuthenticated(); expect(outsidePiFrame()).toBe(false); });
  it('no: the Hub owns this Pi session (ADR-007)', () => {
    w.__TEC_PI_FOREIGN_SESSION = true; expect(outsidePiFrame()).toBe(false);
  });
});

describe('PiFrameGuard: opens the page again, once', () => {
  it('waits for Pi to load the frame first, then opens the same page again', () => {
    render(<PiFrameGuard />);
    vi.advanceTimersByTime(REOPEN_AFTER_MS - 1);
    expect(replace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    const here = window.location.pathname + window.location.search;
    expect(replace).toHaveBeenCalledExactlyOnceWith(`/api/auth/sso-callback?redirect=${encodeURIComponent(here)}`);
  });
  it('the page that came back never does it a second time', () => {
    render(<PiFrameGuard />);
    vi.advanceTimersByTime(REOPEN_AFTER_MS);
    render(<PiFrameGuard />);
    vi.advanceTimersByTime(REOPEN_AFTER_MS * 5);
    expect(replace).toHaveBeenCalledTimes(1);
  });
  it('does nothing in the frame', () => {
    setTop({}); render(<PiFrameGuard />); vi.advanceTimersByTime(REOPEN_AFTER_MS * 2);
    expect(replace).not.toHaveBeenCalled();
  });
  it('does nothing once the page is gone', () => {
    render(<PiFrameGuard />).unmount(); vi.advanceTimersByTime(REOPEN_AFTER_MS * 2);
    expect(replace).not.toHaveBeenCalled();
  });
  it('never takes away what the visitor is typing', () => {
    const field = document.createElement('input'); document.body.appendChild(field); field.focus();
    render(<PiFrameGuard />); vi.advanceTimersByTime(REOPEN_AFTER_MS);
    expect(replace).not.toHaveBeenCalled();
  });
  it('with no storage to remember it, it does not start', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => (k === '__tec_handoff_entry' ? '1' : null),
      setItem: () => { throw new Error('blocked'); },
    });
    expect(outsidePiFrame()).toBe(true);
    expect(reopenOnce()).toBe(false);
    vi.unstubAllGlobals();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('a payment tap while Pi is silent', () => {
  const pay = () => createU2APayment(10, 'Epic Pro', { item_id: 'epic_pro_monthly' }, 'pay-1');

  it('outside the frame: says to open again from the Hub, long before 90 seconds', async () => {
    const done = vi.fn(); void pay().then(done);
    await vi.advanceTimersByTimeAsync(SILENT_AFTER_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledWith({ status: 'error', success: false, message: openAgainMessage() });
    expect(SILENT_AFTER_MS).toBeLessThan(60_000);
  });
  it('inside the frame: the wait stays 90 seconds (Pi may be asking for consent)', async () => {
    setTop({});
    const done = vi.fn(); void pay().then(done);
    await vi.advanceTimersByTimeAsync(89_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('the page is not opened again under a payment', () => {
    render(<PiFrameGuard />); void pay();
    vi.advanceTimersByTime(REOPEN_AFTER_MS);
    expect(replace).not.toHaveBeenCalled();
  });
  it('an answer that comes after the message never opens the wallet', async () => {
    let answer: (v: unknown) => void = () => undefined;
    (w.Pi as { authenticate: unknown }).authenticate = vi.fn(() => new Promise((r) => { answer = r; }));
    const p = pay();
    await vi.advanceTimersByTimeAsync(SILENT_AFTER_MS);
    await p;
    answer({ accessToken: 't', user: { username: 'u' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(createPayment).not.toHaveBeenCalled();
  });
  it('an answer in time: the wallet opens and the full wait is back', async () => {
    (w.Pi as { authenticate: unknown }).authenticate = vi.fn(async () => ({ accessToken: 't', user: { username: 'u' } }));
    const done = vi.fn(); void pay().then(done);
    await vi.advanceTimersByTimeAsync(SILENT_AFTER_MS + 1);
    expect(createPayment).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('the message', () => {
  it('speaks the page language', () => {
    expect(openAgainMessage()).toMatch(/open it again from the Hub/);
    document.documentElement.lang = 'ar';
    expect(openAgainMessage()).toMatch(/افتحه تاني من الـ Hub/);
  });
});
