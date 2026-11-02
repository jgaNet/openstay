import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { QuoteView } from '@Contexts/Booking/Application/ReadModel/QuoteView';
import { TravellerQuoteView } from '@Contexts/Booking/Application/ReadModel/TravellerQuoteView';
import { NightlyPriceView } from '@Contexts/Booking/Application/ReadModel/NightlyPriceView';
import { isValidAt, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type QuoteRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
  valid_until: string;
  promotion_code: string | null;
  nightly_prices: string;
};

type TravellerQuoteRow = {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  total: number;
  valid_until: string;
};

/** Quotes as a screen reads them, from the reader connection: committed rows only. */
export class PostgresQuoteQueries implements IQuoteQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async forTraveller(travellerId: string, at: Date = new Date()): Promise<TravellerQuoteView[]> {
    const rows = (await this.db.reader.all(
      `SELECT id, listing_id, check_in, check_out, guests, total, valid_until FROM quotes
         WHERE traveller_id = ? ORDER BY created_at DESC, seq DESC`,
      travellerId,
    )) as TravellerQuoteRow[];
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: Number(row.guests),
      total: Number(row.total),
      validUntil: row.valid_until,
      valid: isValidAt(new Date(row.valid_until), at),
    }));
  }

  async findView(id: string): Promise<QuoteView | undefined> {
    const row = (await this.db.reader.get(
      `SELECT id, listing_id, traveller_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before,
           valid_until, promotion_code, nightly_prices
         FROM quotes WHERE id = ?`,
      id,
    )) as QuoteRow | undefined;
    return row ? toView(row) : undefined;
  }
}

function toView(row: QuoteRow): QuoteView {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: Number(row.guests),
    nights: Number(row.nights),
    lines: JSON.parse(row.lines) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices) as NightlyPriceView[],
    total: Number(row.total),
    cancellationPolicy: row.cancellation_policy,
    houseRules: {
      pets: Number(row.house_pets) === 1,
      smoking: Number(row.house_smoking) === 1,
      events: Number(row.house_events) === 1,
      checkInFrom: row.house_check_in_from,
      checkOutBefore: row.house_check_out_before,
    },
    validUntil: row.valid_until,
    code: row.promotion_code ?? null,
  };
}
