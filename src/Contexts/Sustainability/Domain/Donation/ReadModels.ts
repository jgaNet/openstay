import { DonationStatus } from './DTOs';

/** A donation as it is kept, for the readers: the donor's account, when it was pledged, and what the donation shows. */
export interface DonationRecord {
  id: string;
  accountId: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: DonationStatus;
  fee: number;
  createdAt: string;
  /** The monthly donation it is one month of, or null for a donation given once (ADR 139). */
  monthlyDonationId: string | null;
}

/** A donation as the donor reads it (request 80): `payUrl` is null until the provider answered; `fee` is 0 until paid. */
export interface DonationView {
  id: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: DonationStatus;
  payUrl: string | null;
  fee: number;
  /** The monthly donation it is one month of, or null for a donation given once (ADR 139). */
  monthlyDonationId: string | null;
}

/** A donor as the public reads them (request 81): a name and an amount, nothing that says who gave beyond the name they chose. */
export interface DonorView {
  name: string;
  amount: number;
}
