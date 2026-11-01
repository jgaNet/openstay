import type { CancellationPolicy } from '../listings/listing';
import type { QuoteLine } from '../quotes/quote';

export const BOOKING_STATUSES = ['confirmed'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/**
 * A stay that is booked. It keeps what its quote showed: the lines, the total and the cancellation policy, whatever the
 * listing says afterwards.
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
}
