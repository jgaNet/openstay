import { ISupportCounts } from '@Contexts/Backoffice/Application/Ports/ISupportCounts';
import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';
import { ITicketQueries } from '@Contexts/Support/Domain/Ticket/Ports/ITicketQueries';

/** Answers the claims to decide and the tickets not answered from Support's read models. */
export class SupportSupportCounts implements ISupportCounts {
  constructor(
    private readonly claims: IClaimQueries,
    private readonly tickets: ITicketQueries,
  ) {}

  claimsToDecide(): Promise<number> {
    return this.claims.countToDecide();
  }

  ticketsUnanswered(): Promise<number> {
    return this.tickets.countByStatus('open');
  }
}
