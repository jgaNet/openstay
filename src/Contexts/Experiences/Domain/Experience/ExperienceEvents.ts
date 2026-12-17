import { DomainEvent } from '@Architecture/Domain';

/** An account drafted an experience, for itself or for an organisation it owns or manages. */
export class ExperienceDraftedEvent extends DomainEvent<{
  experienceId: string;
  accountId: string;
  organisationId: string | null;
  at: string;
}> {}

/** What an experience says of itself changed: its language, its title, its description and its categories. */
export class ExperienceDescribedEvent extends DomainEvent<{ experienceId: string; by: string; at: string }> {}

/** An experience was placed on the map, or moved: its point, its city, its country and the time zone of its place. */
export class ExperienceLocatedEvent extends DomainEvent<{
  experienceId: string;
  latitude: number;
  longitude: number;
  by: string;
  at: string;
}> {}

/** How a person attends an experience was set: free, or booked at its organiser's. */
export class ExperienceAccessSetEvent extends DomainEvent<{
  experienceId: string;
  mode: string;
  by: string;
  at: string;
}> {}

/** An experience was published: anyone reads it and finds it near its place. */
export class ExperiencePublishedEvent extends DomainEvent<{ experienceId: string; by: string; at: string }> {}

/** When a permanent experience is open was set, replaced or cleared: its weekly opening hours and the dates it is closed. */
export class OpeningHoursSetEvent extends DomainEvent<{
  experienceId: string;
  /** Whether it has opening hours now; false once they are cleared. */
  open: boolean;
  by: string;
  at: string;
}> {}

/** The best times to visit an experience were set, replaced or cleared, with the crowd its organiser expects at each. */
export class BestTimesSetEvent extends DomainEvent<{ experienceId: string; count: number; by: string; at: string }> {}

/** A photo was added to an experience, last of its photos: its id and the key of its object in the store. */
export class ExperiencePhotoAddedEvent extends DomainEvent<{
  experienceId: string;
  photoId: string;
  key: string;
  by: string;
  at: string;
}> {}

/** The photos of an experience were put in a new order, the first the cover. */
export class ExperiencePhotosReorderedEvent extends DomainEvent<{
  experienceId: string;
  photoIds: string[];
  by: string;
  at: string;
}> {}

/** A photo was removed from an experience: the key of its object, which a reaction removes from the store once this is durable. */
export class ExperiencePhotoRemovedEvent extends DomainEvent<{
  experienceId: string;
  photoId: string;
  key: string;
  by: string;
  at: string;
}> {}

/** An experience's title and description were written, or rewritten, in a language other than its default one. */
export class ExperienceTranslatedEvent extends DomainEvent<{
  experienceId: string;
  language: string;
  by: string;
  at: string;
}> {}

/** An experience's indicative price was set or replaced: free, or a price per adult and optionally per child in a currency. */
export class ExperiencePricedEvent extends DomainEvent<{
  experienceId: string;
  free: boolean;
  by: string;
  at: string;
}> {}

/** A published experience was unpublished: back with its organiser side, no longer found nor read by anyone else. */
export class ExperienceUnpublishedEvent extends DomainEvent<{ experienceId: string; by: string; at: string }> {}

/** An experience was archived, for good: no longer found nor read by anyone but its organiser side, and changed by nobody. */
export class ExperienceArchivedEvent extends DomainEvent<{ experienceId: string; by: string; at: string }> {}

/**
 * Moderation suspended an experience, upholding a report of it (ReportUpheld): apart from its organiser's own status, it is no longer
 * found nor read by anyone but its organiser side and the administrators, until an administrator reinstates it.
 */
export class ExperienceSuspendedEvent extends DomainEvent<{ experienceId: string; reportId: string; at: string }> {}

/**
 * The upheld decision that suspended an experience by moderation was reversed on appeal (ADR 154, Moderation's ReportReversed): it is
 * shown again as its status says, as a reinstatement makes it. Moderation told its organiser; nothing is told here.
 */
export class ExperienceModerationSuspensionLiftedEvent extends DomainEvent<{ experienceId: string; at: string }> {}

/**
 * An administrator reinstated an experience moderation suspended, with the note saying why: it is shown again as its status says. The
 * administrator, the note and the time of the decision are kept with the fact, for the audit log.
 */
export class ExperienceReinstatedEvent extends DomainEvent<{
  experienceId: string;
  note: string;
  adminId: string;
  at: string;
}> {}
