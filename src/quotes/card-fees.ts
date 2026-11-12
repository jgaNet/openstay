import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { COUNTRIES, Country } from '../listings/countries';
import { Currency } from '../listings/currencies';
import type { PaymentProvider } from '../payments/provider';
import { inTransaction } from '../transactions';
import type { QuoteLine } from './quotes';

/** The label of the card fee line of a quote, the provider's fee for paying the booking (request 90). */
export const CARD_FEE_LABEL = 'cardFee';

/** Whether a line of a quote is the card fee line. */
export function isCardFee(line: QuoteLine): boolean {
  return line.label === CARD_FEE_LABEL;
}

/** The most answers of the provider's schedule one card fee asks for before it is refused as not settling. */
const MAX_FEE_STEPS = 50;

/**
 * Checks the countries an administrator passes the card fee on in (request 90): a list of codes of `COUNTRIES`, each once, in any
 * order. Anything else is refused with a 422. Answers the list in alphabetical order.
 */
export function checkPassThroughCountries(input: unknown): Country[] {
  if (!Array.isArray(input)) {
    throw new Refusal(422, 'the countries are a list');
  }
  const named = new Set<Country>();
  for (const code of input) {
    const country = COUNTRIES.find(candidate => candidate === code);
    if (country === undefined) {
      throw new Refusal(422, `a country is one of ${COUNTRIES.join(', ')}, not ${String(code)}`);
    }
    named.add(country);
  }
  return [...named].sort();
}

/**
 * The card fee a traveller pays where the law allows it (request 90): the countries an administrator lists, kept in the database,
 * and the provider's fee schedule. The schedule is asked for, never copied.
 */
export class CardFees {
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /** The countries the card fee is passed on in, in alphabetical order; `[]` until an administrator sets them. */
  async passedOn(): Promise<Country[]> {
    const rows = await this.database
      .prepare('SELECT country FROM fee_pass_through_countries')
      .all<{ country: string }>();
    return rows.map(row => row.country as Country).sort();
  }

  /**
   * Sets the countries the card fee is passed on in, replacing the list, and writes the entry of the audit log in the same
   * transaction. Refused (422) for a country that is not one of `COUNTRIES`; then nothing is set. Answers the list as kept.
   */
  async set(adminId: string, input: unknown): Promise<Country[]> {
    const countries = checkPassThroughCountries(input);
    return inTransaction(this.database, async () => {
      await this.database.prepare('DELETE FROM fee_pass_through_countries').run();
      for (const country of countries) {
        await this.database.prepare('INSERT INTO fee_pass_through_countries (country) VALUES (?)').run(country);
      }
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'fee-pass-through-set',
        subjectId: 'fee-pass-through',
        note: null,
      });
      return countries;
    });
  }

  /**
   * The card fee line of a quote in `country`, for a stay whose other lines add up to `others` cents in `currency`, or `undefined`
   * when the country is not one the card fee is passed on in. The line is the provider's fee on the whole payment, so the provider
   * keeps exactly that line: the smallest `c` for which the fee on `others + c` is `c`. It starts from the fee on `others`, and asks
   * again with the last answer added, until the answer no longer changes. Refused (409) without a provider, and unavailable (424)
   * while the provider does not answer its schedule.
   */
  async lineFor(country: Country, currency: Currency, others: number): Promise<QuoteLine | undefined> {
    const listed = await this.database
      .prepare('SELECT 1 FROM fee_pass_through_countries WHERE country = ?')
      .get(country);
    if (listed === undefined) {
      return undefined;
    }
    if (this.provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    let fee = await this.provider.fee(others, currency);
    for (let step = 1; ; step++) {
      const next = await this.provider.fee(others + fee, currency);
      if (next === fee) {
        break;
      }
      if (step >= MAX_FEE_STEPS) {
        throw new Refusal(424, 'the payment provider did not settle its fee, try again');
      }
      fee = next;
    }
    return { label: CARD_FEE_LABEL, for: 'external', amount: fee };
  }
}
