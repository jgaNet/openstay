import { HistoryStatus } from '@Contexts/Booking/Domain/Booking/BookingHistory';

/** One change of a booking's state as a screen reads it: the status it moved to, who made it (null for nobody), and when. */
export interface BookingStepView {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/** A booking's history with its parties: the traveller who made it, the host of its listing, and every change, oldest first. */
export interface BookingHistoryView {
  listingId: string;
  travellerId: string;
  hostId: string;
  steps: BookingStepView[];
}
