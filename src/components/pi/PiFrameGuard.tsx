'use client';

// Renders nothing. Opens the page again, once, when Pi Browser left this tab outside its frame (lib/pi/pi-frame.ts).

import { useEffect } from 'react';
import { reopenOnce, REOPEN_AFTER_MS } from '@/lib/pi/pi-frame';

export function PiFrameGuard() {
  useEffect(() => {
    const timer = setTimeout(reopenOnce, REOPEN_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
