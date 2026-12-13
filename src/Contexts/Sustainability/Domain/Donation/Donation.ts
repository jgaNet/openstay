import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { DONATION_STATUSES, DonationSnapshot, DonationStatus } from './DTOs';
import {
  DonationFailedEvent,
  DonationPaidEvent,
  DonationPledgedEvent,
  DonationReceivedEvent,
} from '@Contexts/Sustainability/Domain/Donation/Events/DonationEvents';
import { InvalidDonationAmount, InvalidDonationName } from './DonationExceptions';

/**
 * A donation (request 80): what an account gives to Port Ouvert through the provider, alone or beside one of its own bookings. It is never a
 * booking's money: it changes no total, payment, refund or statement of any booking. Its id is born here, when it is pledged; it stays
 * `pending` until the provider says it is paid or failed, and `paid` is final.
 */
export class Donation extends AggregateRoot {
  readonly #accountId: string;
  readonly #amount: number;
  readonly #bookingId: string | null;
  readonly #public: boolean;
  readonly #name: string | null;
  readonly #createdAt: string;
  readonly #monthlyDonationId: string | null;
  #status: DonationStatus;
  #fee: number;
  #paidAt: string | null;

  private constructor(id: Id, version: number, s: Omit<DonationSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#accountId = s.accountId;
    this.#amount = s.amount;
    this.#bookingId = s.bookingId;
    this.#public = s.public;
    this.#name = s.name;
    this.#createdAt = s.createdAt;
    this.#status = s.status;
    this.#fee = s.fee;
    this.#paidAt = s.paidAt;
    this.#monthlyDonationId = s.monthlyDonationId;
  }

  /**
   * Pledges a donation: an amount in cents, at least 100, and, when it is public, a name of 1 to 100 characters. A donation that is not public
   * keeps no name. The booking it is given beside is checked by the handler, which asks Booking whether it is the donor's.
   */
  static pledge(input: {
    accountId: string;
    amount: number;
    bookingId: string | null;
    public: boolean;
    name: string | null;
    at: Date;
  }): IResult<Donation> {
    if (!Number.isInteger(input.amount) || input.amount < 100) {
      return Result.fail(new InvalidDonationAmount(input.amount));
    }
    let name: string | null = null;
    if (input.public) {
      const given = input.name ?? '';
      if (given.length < 1 || given.length > 100 || given.trim().length === 0) {
        return Result.fail(new InvalidDonationName(given.length));
      }
      name = given;
    }

    const at = input.at.toISOString();
    const donation = new Donation(Id.generate(), 0, {
      accountId: input.accountId,
      amount: input.amount,
      bookingId: input.bookingId,
      public: input.public,
      name,
      createdAt: at,
      status: 'pending',
      fee: 0,
      paidAt: null,
      monthlyDonationId: null,
    });
    donation.record(
      DonationPledgedEvent.set({
        donationId: donation._id.value,
        accountId: input.accountId,
        bookingId: input.bookingId,
        amount: input.amount,
        at,
      }),
    );
    return Result.ok(donation);
  }

  /**
   * One month of a monthly donation, which the provider took (ADR 139): a donation of its own, paid at once with the provider's fee,
   * naming the monthly donation and carrying its donor's choice to be shown by name. The amount is what the provider took. It opens no
   * payment, and is never given beside a booking.
   */
  static receive(input: {
    accountId: string;
    monthlyDonationId: string;
    amount: number;
    fee: number;
    public: boolean;
    name: string | null;
    at: Date;
  }): IResult<Donation> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      return Result.fail(new InvalidDonationAmount(input.amount));
    }
    const at = input.at.toISOString();
    const donation = new Donation(Id.generate(), 0, {
      accountId: input.accountId,
      amount: input.amount,
      bookingId: null,
      public: input.public,
      name: input.public ? input.name : null,
      createdAt: at,
      status: 'paid',
      fee: input.fee,
      paidAt: at,
      monthlyDonationId: input.monthlyDonationId,
    });
    donation.record(
      DonationReceivedEvent.set({
        donationId: donation._id.value,
        accountId: input.accountId,
        monthlyDonationId: input.monthlyDonationId,
        amount: input.amount,
        fee: input.fee,
        at,
      }),
    );
    return Result.ok(donation);
  }

  /** The provider said the donation is paid, with its fee. A paid donation changes nothing more and records nothing. */
  markPaid(input: { fee: number; at: Date }): IResult<string> {
    const donationId = this._id.value;
    if (this.#status === 'paid') return Result.ok(donationId);

    this.#status = 'paid';
    this.#fee = input.fee;
    this.#paidAt = input.at.toISOString();
    this.record(
      DonationPaidEvent.set({
        donationId,
        accountId: this.#accountId,
        fee: input.fee,
        at: input.at.toISOString(),
      }),
    );
    return Result.ok(donationId);
  }

  /** The provider said the donation failed. A donation that is paid is final, and one already failed records nothing. */
  markFailed(input: { at: Date }): IResult<string> {
    const donationId = this._id.value;
    if (this.#status !== 'pending') return Result.ok(donationId);

    this.#status = 'failed';
    this.record(DonationFailedEvent.set({ donationId, accountId: this.#accountId, at: input.at.toISOString() }));
    return Result.ok(donationId);
  }

  /** Rebuilds a donation from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: DonationSnapshot): Donation {
    const { id, version, ...rest } = snapshot;
    if (!DONATION_STATUSES.includes(rest.status) || !Number.isInteger(rest.amount)) {
      throw new Error(`Corrupted donation ${id}`);
    }
    return new Donation(new Id(id), version, rest);
  }

  get accountId(): string {
    return this.#accountId;
  }

  toSnapshot(): DonationSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      accountId: this.#accountId,
      amount: this.#amount,
      bookingId: this.#bookingId,
      public: this.#public,
      name: this.#name,
      status: this.#status,
      fee: this.#fee,
      createdAt: this.#createdAt,
      paidAt: this.#paidAt,
      monthlyDonationId: this.#monthlyDonationId,
    };
  }
}
