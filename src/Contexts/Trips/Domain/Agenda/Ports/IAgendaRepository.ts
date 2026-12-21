import { IResult } from '@Architecture/Domain';

import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';

/** Loads and saves agendas, one per account (ADR 193). */
export interface IAgendaRepository {
  /** The agenda of an account, or null before it kept anything. */
  findByOwner(accountId: string): Promise<Agenda | null>;
  /** Saves the agenda at the version it was read at; one changed since, or a second for the same account, is a ConcurrencyConflict. */
  save(agenda: Agenda): Promise<IResult<undefined>>;
}
