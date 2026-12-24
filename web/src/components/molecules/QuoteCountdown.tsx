import { useEffect, useState } from 'preact/hooks';

import { words } from '@web/lib/akoste';

/** The seconds left before `until` (an instant the API answered), counted on this device's clock, as the site counts them. */
export function useSecondsLeft(until: string | null): number {
  const left = () => (until ? Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000)) : 0);
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    if (!until) return;
    const timer = setInterval(() => {
      const now = left();
      setSeconds(now);
      if (!now) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return seconds;
}

/** How long a quote still holds (`#countdown`): minutes and seconds, or that it has expired. */
export function QuoteCountdown({ left }: { left: number }) {
  const T = words();
  return (
    <p class="muted small" id="countdown">
      {left
        ? T.countdown.replace('{m}', String(Math.floor(left / 60))).replace('{s}', String(left % 60).padStart(2, '0'))
        : T.quoteExpired}
    </p>
  );
}
