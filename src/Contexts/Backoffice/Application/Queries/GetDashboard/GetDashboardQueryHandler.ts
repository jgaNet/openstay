import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IAdministrators } from '@Contexts/Backoffice/Application/Ports/IAdministrators';
import { IBookingCounts } from '@Contexts/Backoffice/Application/Ports/IBookingCounts';
import { IPaymentCounts } from '@Contexts/Backoffice/Application/Ports/IPaymentCounts';
import { IReportCounts } from '@Contexts/Backoffice/Application/Ports/IReportCounts';
import { ISupportCounts } from '@Contexts/Backoffice/Application/Ports/ISupportCounts';
import { DashboardReadModel } from '@Contexts/Backoffice/Domain/Dashboard/ReadModels';
import { NotAnAdministrator } from '@Contexts/Backoffice/Domain/AuditEntry/AuditEntryExceptions';

const DAY_MS = 86_400_000;

/**
 * What waits for Akoste's people, each counted as it is at the moment it is read (feature 99). Only an administrator reads it, and
 * reading it changes nothing. "Today" is the day of Akoste's clock, in UTC: from its first instant to the next day's.
 */
export class GetDashboardQueryHandler extends QueryHandler<IBookingCounts, void, IResult<DashboardReadModel>> {
  constructor(
    bookings: IBookingCounts,
    private readonly payments: IPaymentCounts,
    private readonly reports: IReportCounts,
    private readonly support: ISupportCounts,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super(bookings);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Backoffice');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  async execute(_: void, _context: ExecutionContext): Promise<IResult<DashboardReadModel>> {
    const today = dayOf(this.clock());
    const from = `${today}T00:00:00.000Z`;
    const to = new Date(Date.parse(from) + DAY_MS).toISOString();

    const [bookingsToday, failedPaymentsToday, heldPayouts, openReports, openClaims, unansweredTickets] =
      await Promise.all([
        this.queries.madeBetween(from, to),
        this.payments.failedBetween(from, to),
        this.payments.heldOn(today),
        this.reports.open(),
        this.support.claimsToDecide(),
        this.support.ticketsUnanswered(),
      ]);
    return Result.ok({ bookingsToday, failedPaymentsToday, heldPayouts, openReports, openClaims, unansweredTickets });
  }
}
