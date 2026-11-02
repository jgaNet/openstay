/**
 * Where a booking is in its life: waiting for its host's decision (requested), confirmed, declined by its host, expired
 * because its host did not decide in time, cancelled by its traveller or its host after it was confirmed, or lapsed because
 * nobody paid it by its deadline. A confirmed booking made at once is confirmed from the start.
 */
export const BookingStatus = {
  REQUESTED: 'requested',
  CONFIRMED: 'confirmed',
  DECLINED: 'declined',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
  LAPSED: 'lapsed',
} as const;

export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

/**
 * The status a booking reads as at `at`. A request whose time has passed reads as expired at once, whether or not
 * anyone has acted and whether or not the expiry has been recorded yet: the stored status is only what was recorded.
 */
export function statusAt(stored: BookingStatus, expiresAt: Date | undefined, at: Date): BookingStatus {
  if (stored === BookingStatus.REQUESTED && expiresAt !== undefined && at.getTime() >= expiresAt.getTime()) {
    return BookingStatus.EXPIRED;
  }
  return stored;
}
