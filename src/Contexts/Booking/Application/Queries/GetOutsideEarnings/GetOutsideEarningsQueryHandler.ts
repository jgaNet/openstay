import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Currency } from '@SharedKernel/Domain/Money';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { InvalidYear } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { OutsideEarningsMonth } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';

export type GetOutsideEarningsQuery = { year: unknown; currency?: unknown };

const ascending = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * What a host earned elsewhere in a year, per month and currency (the outside-stays storm): the amounts the host said each stay taken
 * elsewhere was let for, in the month it arrives, counted when it was stayed or stands; a stay with no amount said adds nothing. Never added
 * to what Port Ouvert moved, which Payments answers apart. Asked as the host's earnings are: a year (YYYY) and, optionally, one currency of the
 * four. Only a host reads it: any other account is refused.
 */
export class GetOutsideEarningsQueryHandler extends QueryHandler<
  IOutsideStayQueries,
  GetOutsideEarningsQuery,
  IResult<OutsideEarningsMonth[]>
> {
  constructor(
    queries: IOutsideStayQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(query: GetOutsideEarningsQuery, context: ExecutionContext): Promise<IResult<OutsideEarningsMonth[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const { year } = query;
    if (typeof year !== 'string' || !/^\d{4}$/.test(year) || year === '9999') return Result.fail(new InvalidYear(year));
    let currency: string | null = null;
    if (query.currency !== undefined) {
      const asked = Currency.create(query.currency);
      if (asked.isFailure()) return Result.fail(asked.error);
      currency = asked.data.code;
    }

    const next = String(Number(year) + 1).padStart(4, '0');
    const stays = await this.queries.ofHostBetween(by.data.value, `${year}-01-01`, `${next}-01-01`);
    const months = new Map<string, OutsideEarningsMonth>();
    for (const stay of stays) {
      if (!stay.stayed || stay.amount === null || stay.currency === null) continue;
      if (stay.checkIn.slice(0, 4) !== year || (currency !== null && stay.currency !== currency)) continue;
      const month = stay.checkIn.slice(0, 7);
      const key = `${month} ${stay.currency}`;
      const line = months.get(key) ?? { month, currency: stay.currency, amount: 0, stays: 0 };
      line.amount += stay.amount;
      line.stays += 1;
      months.set(key, line);
    }
    return Result.ok(
      [...months.values()].sort((a, b) => ascending(a.month, b.month) || ascending(a.currency, b.currency)),
    );
  }
}
