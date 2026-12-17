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
