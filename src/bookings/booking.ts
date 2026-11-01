import type { CancellationPolicy } from '../listings/listing';
import type { QuoteLine } from '../quotes/quote';

/**
 * `requested`: a request waiting for its host, holding its nights until it is decided or expires. `confirmed`: the stay
 * is booked. `declined`: the host said no, and the nights are free. `expired`: no decision came in time, and the nights
 * are free.
 */
export const BOOKING_STATUSES = ['requested', 'confirmed', 'declined', 'expired'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/**
 * A stay that is booked, or requested. It keeps what its quote showed: the lines, the total and the cancellation policy,
 * whatever the listing says afterwards. A waiting request also says when it expires.
 */
export interface Booking {
  readonly id: string;
  readonly listingId: string;
  readonly travellerId: string;
  readonly hostId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  readonly cancellationPolicy: CancellationPolicy;
  readonly status: BookingStatus;
  /** When a waiting request expires. Only a `requested` booking has it. */
  readonly expiresAt?: string;
}
