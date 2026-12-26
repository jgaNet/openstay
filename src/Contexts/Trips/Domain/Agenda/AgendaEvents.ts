import { DomainEvent } from '@Architecture/Domain';

type AgendaFact = { agendaId: string; ownerId: string; at: string };

/** A person's agenda was opened, with the first thing they kept in it (ADR 193). */
export class AgendaOpenedEvent extends DomainEvent<AgendaFact> {}
/** Something to do was kept in an agenda. */
export class AgendaEntryAddedEvent extends DomainEvent<AgendaFact & { entryId: string; day: string }> {}
/** An entry of an agenda changed. */
export class AgendaEntryChangedEvent extends DomainEvent<AgendaFact & { entryId: string; day: string }> {}
/** An entry was removed from its agenda. */
export class AgendaEntryRemovedEvent extends DomainEvent<AgendaFact & { entryId: string }> {}
/** An entry left its agenda for a trip, where it is a visit with the same id. */
export class AgendaEntryAttachedEvent extends DomainEvent<AgendaFact & { entryId: string; tripId: string }> {}
/** A visit came back from a trip into an agenda, with the same id: detached by its member, or its trip deleted. */
export class AgendaEntryReturnedEvent extends DomainEvent<AgendaFact & { entryId: string; tripId: string }> {}
/** The owner renewed their agenda's calendar link; the old one reads nothing from then on. */
export class AgendaCalendarLinkRenewedEvent extends DomainEvent<AgendaFact> {}
/** An agenda's owner passed a thing to do found in a search: it is not proposed to them again. */
export class ActivityPassedEvent extends DomainEvent<AgendaFact & { activityId: string }> {}
