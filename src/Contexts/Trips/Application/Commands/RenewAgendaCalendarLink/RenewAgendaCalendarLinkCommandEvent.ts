import { CommandEvent } from '@Architecture/Domain';

/** The owner renews their agenda's calendar link (ADR 192). */
export class RenewAgendaCalendarLinkCommandEvent extends CommandEvent<Record<string, never>> {}
