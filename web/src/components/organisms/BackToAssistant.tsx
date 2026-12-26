import { useEffect, useState } from 'preact/hooks';

import { Spinner } from '@web/components/atoms/Spinner';
import { S, words } from '@web/lib/akoste';
import { B, type MyBooking } from '@web/lib/myBookings';
import { useMyBookings } from '@web/stores/myBookings';

/**
 * The way back to the assistant that asked for a payment (the site's former bookings.js): the booking is read again until its payment is paid
 * (the provider's word reaches Akoste a moment after the person paid), then the page offers the way back and closes itself where
 * the browser lets a page close. A payment still not confirmed only offers the way back.
 */
export function BackToAssistant({
  bookingId,
  client,
  auth,
}: {
  bookingId: string;
  client: string | null;
  auth: string;
}) {
  const [paid, setPaid] = useState<boolean | null>(null);
  const T = words();
  const known = B().assistantOf(client);
  const name = known ? known.name : T.yourAssistant;
  useEffect(() => {
    let gone = false;
    void (async () => {
      for (let i = 0; i < 12 && !gone; i++) {
        const r = await S()
          .call<MyBooking>('/bookings/' + encodeURIComponent(bookingId), { auth })
          .catch(() => ({ status: 0, data: null }));
        if (r.status === 200 && r.data && r.data.payment && r.data.payment.status === 'paid') {
          if (i > 0) useMyBookings.getState().read();
          setPaid(true);
          setTimeout(() => window.close(), 2500);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, i < 4 ? 1000 : 2000));
      }
      if (!gone) setPaid(false);
    })();
    return () => {
      gone = true;
    };
  }, []);
  return (
    <div class="back-to-assistant" role="status">
      {paid === null ? (
        // While the provider's word is awaited, the page says so.
        <p class="alert notice waiting">
          <Spinner />
          {T.checkingPaid}
        </p>
      ) : (
        <>
          <p class={`alert ${paid ? 'ok' : 'notice'}`}>
            {String(paid ? T.paidBack : T.notPaidBack).replace('{client}', name)}
          </p>
          {known && (
            <div class="actions">
              <a class="pill-btn primary" id="back-to" data-leaves href={known.home}>
                {String(T.backTo).replace('{client}', known.name)}
              </a>
            </div>
          )}
        </>
      )}
    </div>
  );
}
