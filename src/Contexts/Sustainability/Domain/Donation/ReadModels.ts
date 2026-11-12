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
}
