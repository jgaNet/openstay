import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An outside calendar a listing follows has stopped answering, or answers again (the calendar-sync-health storm), in Booking's words:
 * `id` is the fact's identity, born in Booking, under which the host is told once; `listingId` and `hostId` are the listing's; `url` is
 * the calendar's address, a secret of the host's told only to them; `reason` why its fetches failed, `unreachable` (no answer, or not a
 * success) or `notACalendar` (an answer that is not an iCalendar file); `lastAnsweredAt` when it last answered, an ISO instant: for a
 * calendar that stopped, its last read, null when it never answered; for one that answers again, the read that ended the outage.
 */
export interface OutsideCalendarHealthPayload {
  id: string;
  listingId: string;
  hostId: string;
  url: string;
  reason: 'unreachable' | 'notACalendar';
  lastAnsweredAt: string | null;
}

/** Six hours without a successful read of an outside calendar, told once per outage. */
export class OutsideCalendarStoppedAnsweringIntegrationEvent extends IntegrationEvent<OutsideCalendarHealthPayload> {}

/** The first successful read of an outside calendar after it stopped answering. */
export class OutsideCalendarAnsweringAgainIntegrationEvent extends IntegrationEvent<OutsideCalendarHealthPayload> {}
