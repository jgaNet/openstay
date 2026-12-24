import { S, words } from '@web/lib/akoste';

/** An event venue's deposit, as the API answers it (GET /bookings/{id}/deposit). */
export type StayDeposit = {
  status: string;
  amount: number;
  currency: string;
  holdOn: string;
  releaseOn: string;
  captured?: number;
  claimed?: boolean;
  failure?: string;
};

/** What a deposit is, in the page's words (`deposit.status`), its amounts and days written in. */
export function depositSaid(d: StayDeposit): string {
  const T = words();
  const D = T.deposit;
  const money = (c: number) => S().money(c, d.currency, T.locale);
  const day = (iso: string) => S().day(iso, T.locale);
  return String(D.status[d.status] || d.status)
    .replace('{amount}', money(d.amount))
    .replace('{holdOn}', day(d.holdOn))
    .replace('{releaseOn}', day(d.releaseOn))
    .replace('{captured}', money(d.captured || 0));
}

/** The words of an event booked with a venue (`event.line`), its type in the page's words. */
export function eventSaid(event: { type: string; attendees: number; sleepers: number }): string {
  const E = words().event;
  return String(E.line)
    .replace('{type}', E.types[event.type] || event.type)
    .replace('{n}', String(event.attendees))
    .replace('{sleepers}', String(event.sleepers));
}
