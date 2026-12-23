import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { IExchangeRates } from '@Contexts/Payments/Application/Ports/IExchangeRates';
import { IListingCountries } from '@Contexts/Payments/Application/Ports/IListingCountries';
import { IStayNights } from '@Contexts/Payments/Application/Ports/IStayNights';
import { HostsReportRow, hostsReportOf, ReportYear } from '@Contexts/Payments/Domain/HostsReport/HostsReport';
import { IHostsReportQueries } from '@Contexts/Payments/Domain/HostsReport/Ports/IHostsReportQueries';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

export type GetHostsReportQuery = { year: unknown };

/**
 * An administrator reads the yearly report on hosts for a year (feature 94): what each host earned through the provider, by country and
 * currency, and whether each host is reportable (the DAC7 rules). The stays come from Booking, each listing's country from Listings and the
 * rates from Pricing, each through a port Payments owns; the money is Payments'. Only an administrator, named by ADMIN_EMAILS, reads it, and
 * reading it changes nothing.
 */
export class GetHostsReportQueryHandler extends QueryHandler<
  IHostsReportQueries,
  GetHostsReportQuery,
  IResult<HostsReportRow[]>
> {
  constructor(
    queries: IHostsReportQueries,
    private readonly stayNights: IStayNights,
    private readonly listingCountries: IListingCountries,
    private readonly exchangeRates: IExchangeRates,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  async execute({ year }: GetHostsReportQuery, _context: ExecutionContext): Promise<IResult<HostsReportRow[]>> {
    const period = ReportYear.create(year);
    if (period.isFailure()) return Result.fail(period.error);

    const stays = await this.stayNights.stayNightsCheckingIn(period.data.from, period.data.to);
    const payments = await this.queries.paidPayments();
    const countries = new Map<string, string | null>();
    for (const listingId of new Set(stays.map(stay => stay.listingId))) {
      countries.set(listingId, await this.listingCountries.countryOf(listingId));
    }
    const rates = await this.exchangeRates.rates();

    return Result.ok(hostsReportOf({ stays, payments, countries, rates }));
  }
}
