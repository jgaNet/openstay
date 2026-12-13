import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { AnswerClaimCommandEvent } from '@Contexts/Support/Application/Commands/AnswerClaim/AnswerClaimCommandEvent';
import { AnswerClaimCommandHandler } from '@Contexts/Support/Application/Commands/AnswerClaim/AnswerClaimCommandHandler';
import { DecideClaimCommandEvent } from '@Contexts/Support/Application/Commands/DecideClaim/DecideClaimCommandEvent';
import { DecideClaimCommandHandler } from '@Contexts/Support/Application/Commands/DecideClaim/DecideClaimCommandHandler';
import { OpenClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenClaim/OpenClaimCommandEvent';
import { OpenClaimCommandHandler } from '@Contexts/Support/Application/Commands/OpenClaim/OpenClaimCommandHandler';
import { OpenDamageClaimCommandEvent } from '@Contexts/Support/Application/Commands/OpenDamageClaim/OpenDamageClaimCommandEvent';
import { OpenDamageClaimCommandHandler } from '@Contexts/Support/Application/Commands/OpenDamageClaim/OpenDamageClaimCommandHandler';
import { DepositCaptureDecidedHandler } from '@Contexts/Support/Application/Events/DepositCaptureDecidedHandler';
import { IHeldDeposits } from '@Contexts/Support/Application/Ports/IHeldDeposits';
import { CloseTicketCommandEvent } from '@Contexts/Support/Application/Commands/CloseTicket/CloseTicketCommandEvent';
import { CloseTicketCommandHandler } from '@Contexts/Support/Application/Commands/CloseTicket/CloseTicketCommandHandler';
import { OpenTicketCommandEvent } from '@Contexts/Support/Application/Commands/OpenTicket/OpenTicketCommandEvent';
import { OpenTicketCommandHandler } from '@Contexts/Support/Application/Commands/OpenTicket/OpenTicketCommandHandler';
import { WriteToTicketCommandEvent } from '@Contexts/Support/Application/Commands/WriteToTicket/WriteToTicketCommandEvent';
import { WriteToTicketCommandHandler } from '@Contexts/Support/Application/Commands/WriteToTicket/WriteToTicketCommandHandler';
import { GetMyTicketsQueryHandler } from '@Contexts/Support/Application/Queries/GetMyTickets/GetMyTicketsQueryHandler';
import { GetTicketQueryHandler } from '@Contexts/Support/Application/Queries/GetTicket/GetTicketQueryHandler';
import { GetTicketsQueryHandler } from '@Contexts/Support/Application/Queries/GetTickets/GetTicketsQueryHandler';
import { ClaimDecidedHandler } from '@Contexts/Support/Application/Events/ClaimDecidedHandler';
import { ClaimOpenedHandler } from '@Contexts/Support/Application/Events/ClaimOpenedHandler';
import { ClaimSettledHandler } from '@Contexts/Support/Application/Events/ClaimSettledHandler';
import { ClaimRefundDecidedHandler } from '@Contexts/Support/Application/Events/ClaimRefundDecidedHandler';
import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { IClaimRefunds } from '@Contexts/Support/Application/Ports/IClaimRefunds';
import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { GetBookingClaimsQueryHandler } from '@Contexts/Support/Application/Queries/GetBookingClaims/GetBookingClaimsQueryHandler';
import { GetClaimQueryHandler } from '@Contexts/Support/Application/Queries/GetClaim/GetClaimQueryHandler';
import { GetClaimsToDecideQueryHandler } from '@Contexts/Support/Application/Queries/GetClaimsToDecide/GetClaimsToDecideQueryHandler';
import { ClaimDecidedEvent, ClaimOpenedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';
import { PostgresClaimQueries } from '@Contexts/Support/Infrastructure/PostgresClaimQueries';
import { PostgresClaims } from '@Contexts/Support/Infrastructure/PostgresClaims';
import { PostgresTicketQueries } from '@Contexts/Support/Infrastructure/PostgresTicketQueries';
import { PostgresTickets } from '@Contexts/Support/Infrastructure/PostgresTickets';

/**
 * The Support context, wired to the database (ADR 74). `stays` answers, from Booking's read model, whether a stay took place, who may
 * read its booking and which side the account is on; `administrators` answers, from Accounts, who one is; `refunds` answers, from
 * Payments' read model, the refund a claim's decision made (request 72); `clock` is Port Ouvert's date.
 * A decided claim is said to the audit log as AdministratorDecided by its policy, and a decision for the traveller with an amount is
 * said to Payments as ClaimRefundDecided by another (ADR 75). `deposits` answers, from Payments' read model, the deposit an event venue's
 * booking holds, which a host's damage claim is made against; its decision is said to Payments as DepositCaptureDecided (the event-venues
 * storm).
 */
export function supportWiring(
  database: PostgresDatabase,
  stays: IStays,
  administrators: IAdministrators,
  refunds: IClaimRefunds,
  deposits: IHeldDeposits,
  clock: Clock,
): Module {
  const claims = new PostgresClaims(database);
  const queries = new PostgresClaimQueries(database);
  // Tickets (request 74, ADR 77): an account's conversation with Port Ouvert, read by its account and the administrators.
  const tickets = new PostgresTickets(database);
  const ticketQueries = new PostgresTicketQueries(database);

  return new Module({
    name: 'Support',
    commands: [
      { event: OpenClaimCommandEvent, handlers: [new OpenClaimCommandHandler(claims, stays, clock)] },
      {
        event: OpenDamageClaimCommandEvent,
        handlers: [new OpenDamageClaimCommandHandler(claims, stays, deposits, clock)],
      },
      { event: AnswerClaimCommandEvent, handlers: [new AnswerClaimCommandHandler(claims, stays, clock)] },
      { event: DecideClaimCommandEvent, handlers: [new DecideClaimCommandHandler(claims, administrators, clock)] },
      { event: OpenTicketCommandEvent, handlers: [new OpenTicketCommandHandler(tickets, clock)] },
      {
        event: WriteToTicketCommandEvent,
        handlers: [new WriteToTicketCommandHandler(tickets, administrators, clock)],
      },
      { event: CloseTicketCommandEvent, handlers: [new CloseTicketCommandHandler(tickets, administrators, clock)] },
    ],
    queries: [
      new GetBookingClaimsQueryHandler(queries, stays, administrators, clock),
      new GetClaimQueryHandler(queries, stays, administrators, refunds, clock),
      new GetClaimsToDecideQueryHandler(queries, administrators),
      new GetTicketQueryHandler(ticketQueries, administrators),
      new GetMyTicketsQueryHandler(ticketQueries),
      new GetTicketsQueryHandler(ticketQueries, administrators),
    ],
    domainEvents: [
      {
        event: ClaimDecidedEvent,
        handlers: [
          new ClaimDecidedHandler(),
          new ClaimRefundDecidedHandler(),
          new ClaimSettledHandler(),
          new DepositCaptureDecidedHandler(),
        ],
      },
      { event: ClaimOpenedEvent, handlers: [new ClaimOpenedHandler()] },
    ],
  });
}
