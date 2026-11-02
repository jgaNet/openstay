import { BookingStatus, statusAt } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

/**
 * The step a booking's history records when its dates change while it stays confirmed: its status does not change, so a
 * changed booking can still be cancelled (docs/adr/0020-changing-a-booking-dates.md).
 */
export const CHANGED = 'changed';

/** What a history step says: the status a booking moved to, or `changed`. */
export type HistoryStatus = BookingStatus | typeof CHANGED;

/**
 * One change of a booking's state: the status it moved to, the account that made the change (null when nobody did, as
 * for a booking confirmed at once or a request expired with nobody acting), and the moment it was made.
 */
export interface BookingStep {
  status: HistoryStatus;
  by: string | null;
  at: Date;
}

/** What a booking's row says of its state, as far as a history can be read from it. */
export interface StoredState {
  status: BookingStatus;
  createdAt: Date;
  expiresAt?: Date;
  travellerId: string;
  hostId: string;
  cancelledBy?: CancelledBy;
  cancelledAt?: Date;
}

/**
 * The history of a booking made before its changes were kept: the one state it was in, with the account and the moment
 * its row records. Only the host decides a request, so a confirmed request reads as confirmed by its host; a booking
 * that was declined or accepted does not record when that happened, so it reads as made then (docs/adr/0009).
 */
export function storedStateHistory(stored: StoredState): BookingStep[] {
  switch (stored.status) {
    case BookingStatus.REQUESTED:
      return [{ status: stored.status, by: stored.travellerId, at: stored.createdAt }];
    case BookingStatus.CONFIRMED:
      return [
        {
          status: stored.status,
          by: stored.expiresAt ? stored.hostId : null,
          at: stored.createdAt,
        },
      ];
    case BookingStatus.DECLINED:
      return [{ status: stored.status, by: stored.hostId, at: stored.createdAt }];
    case BookingStatus.EXPIRED:
      return [{ status: stored.status, by: null, at: stored.expiresAt ?? stored.createdAt }];
    case BookingStatus.LAPSED:
      return [{ status: stored.status, by: null, at: stored.createdAt }];
    case BookingStatus.CANCELLED:
      return [
        {
          status: stored.status,
          by: stored.cancelledBy === CancelledBy.HOST ? stored.hostId : stored.travellerId,
          at: stored.cancelledAt ?? stored.createdAt,
        },
      ];
  }
}

/**
 * The history as a screen reads it at `at`: the steps recorded, and the expiry of a request whose time has passed but
 * whose expiry the sweep has not recorded yet. The booking already reads as expired then (BookingStatus's statusAt), so
 * its history says so too, with the same moment the sweep will record.
 */
export function historyAt(recorded: BookingStep[], expiresAt: Date | undefined, at: Date): BookingStep[] {
  const last = recorded[recorded.length - 1];
  if (!last || !expiresAt || last.status !== BookingStatus.REQUESTED) return recorded;
  if (statusAt(last.status, expiresAt, at) !== BookingStatus.EXPIRED) return recorded;
  return [...recorded, { status: BookingStatus.EXPIRED, by: null, at: expiresAt }];
}
