import { CommandEvent } from '@Architecture/Domain';

/** The owner renews their agenda's calendar link (ADR 193). */
export class RenewAgendaCalendarLinkCommandEvent extends CommandEvent<Record<string, never>> {}
