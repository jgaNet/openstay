import { ClaimView } from '@Contexts/Support/Domain/Claim/ReadModels';

/** What the readers of claims read: a claim, a booking's claims, and the claims waiting for an administrator. */
export interface IClaimQueries {
  findView(id: string): Promise<ClaimView | null>;
  /** The booking's claims, the oldest first. */
  listByBooking(bookingId: string): Promise<ClaimView[]>;
  /** The claims open or answered, the oldest first. */
  listToDecide(): Promise<ClaimView[]>;
  /** How many claims wait for a decision, open or answered (feature 99). */
  countToDecide(): Promise<number>;
}
