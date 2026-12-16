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
