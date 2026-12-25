/**
 * The 90 second wait covers one thing: the Pi wallet did not open.
 *
 * It used to keep running with the wallet open. Someone who took longer than that was told the wallet had not opened and
 * to try again, while the payment on their screen could still go through.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createU2APayment, PI_WALLET_DID_NOT_OPEN } from '../lib/pi-payment';
import { piSession } from '../lib/pi/pi-session';

type Callbacks = {
  onReadyForServerApproval: (id: string) => Promise<void>;
  onReadyForServerCompletion: (id: string, txid: string) => Promise<void>;
  onCancel: () => void;
};
const w = window as unknown as { Pi?: unknown };
let cb: Callbacks;
let server: ReturnType<typeof vi.fn>;
const asked = (path: string) => server.mock.calls.filter(([url]) => url === `/api/bff/payment/${path}`).length;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  piSession.reset();
  piSession.markAuthenticated();
  server = vi.fn(async () => Response.json({ success: true }));
  vi.stubGlobal('fetch', server);
  w.Pi = { init: vi.fn(), authenticate: vi.fn(), createPayment: (_d: unknown, c: Callbacks) => { cb = c; } };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete w.Pi; });

const start = async () => {
  const done = vi.fn();
  void createU2APayment(10, 'Epic Pro', {}, 'pay-1').then(done);
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

describe('the 90 second wait', () => {
  it('stops once the wallet is open: a slow payer is never told to try again, and the payment completes', async () => {
    const done = await start();
    await cb.onReadyForServerApproval('pi-1');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(done).not.toHaveBeenCalled();
    await cb.onReadyForServerCompletion('pi-1', 'tx-1');
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledExactlyOnceWith({ status: 'completed', success: true, paymentId: 'pay-1', txid: 'tx-1' });
  });
  it('a wallet that is closed still ends the payment', async () => {
    const done = await start();
    await cb.onReadyForServerApproval('pi-1');
    cb.onCancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledWith({ status: 'cancelled', success: false });
  });
  it('still says so when the wallet never opened', async () => {
    const done = await start();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(done).toHaveBeenCalledWith({ status: 'error', success: false, message: PI_WALLET_DID_NOT_OPEN });
  });
  it('a wallet that opens after that message is not approved, so it cannot take a payment', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(90_000);
    await cb.onReadyForServerApproval('pi-1');
    expect(asked('approve')).toBe(0);
  });
  it('Pi asking twice for the same approval still reaches the server while the payment runs', async () => {
    await start();
    await cb.onReadyForServerApproval('pi-1');
    await cb.onReadyForServerApproval('pi-1');
    expect(asked('approve')).toBe(2);
  });
});
