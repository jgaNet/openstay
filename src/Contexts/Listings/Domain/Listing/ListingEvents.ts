import { DomainEvent } from '@Architecture/Domain';

/** A host drafted a listing: the fact the Listing aggregate records when it is created. */
export class ListingDraftedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}

/** A host, or a manager of its organisation, set the country a listing is in: a different country undoes its verification. */
export class ListingCountrySetEvent extends DomainEvent<{ listingId: string }> {}

/** A host, or a manager of its organisation, set the time zone a listing's times are read in (the arrival hour). */
export class ListingTimeZoneSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host, or a manager of its organisation, wrote what a traveller needs to get in; private to the host side and the paid stays. */
export class ArrivalInstructionsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host, or a manager of its organisation, wrote their local tips; private to the host side and the paid stays, as the arrival instructions. */
export class LocalTipsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host changed what a listing says about its place. */
export class ListingDescribedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing became bookable. Published again after a suspension, it records this fact again. */
export class ListingPublishedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing stopped being bookable, until its host publishes it again. */
export class ListingSuspendedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing is gone for good: it changes no more. */
export class ListingArchivedEvent extends DomainEvent<{ listingId: string }> {}

/** A host changed how short or how long a stay the listing takes. */
export class StayLimitsSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host declared the city's tourist tax of the listing, per guest and per night. */
export class TouristTaxDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host set how the listing is booked: instantly, or on request. A request already made stays a request. */
export class BookingModeSetEvent extends DomainEvent<{ listingId: string; mode: string }> {}

/**
 * A host made a listing free, with the longest stay it takes, or paid again (`free` false, no longest stay): the free-hosting storm.
 * The stays asked after it are taken under it; one accepted before keeps what it was accepted under.
 */
export class FreeHostingSetEvent extends DomainEvent<{
  listingId: string;
  free: boolean;
  maxNights: number | null;
  cardRequired: boolean;
}> {}

/** A host set whether the listing shows in the search: listed, or unlisted (the unlisted-listing storm). */
export class ListingVisibilitySetEvent extends DomainEvent<{ listingId: string; visibility: string }> {}

/** A host declared the amenities of a listing: the whole set, which replaces the one before. */
export class AmenitiesDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host declared the settings of a listing (where it is, what kind of place it is): the whole set, which replaces the one before. */
export class SettingsDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host proposed a setting the list lacks, in their words and a family (ADR 124): shown on the listing, searched by no one yet. */
export class SettingProposedEvent extends DomainEvent<{
  listingId: string;
  key: string;
  wording: string;
  family: string;
  at: string;
}> {}

/**
 * An administrator's decision on a wording reached a listing that proposed it (ADR 124): the proposal left it, and, accepted or
 * merged, the setting joined its settings. It carries what the host is told.
 */
export class ProposedSettingSettledEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  title: string;
  proposalId: string;
  wording: string;
  outcome: 'accepted' | 'merged' | 'refused';
  setting: string | null;
  labels: { fr: string; en: string } | null;
  reason: string | null;
}> {}

/** A host declared the house rules of a listing: pets, smoking and events, and the times of arrival and departure. */
export class HouseRulesDeclaredEvent extends DomainEvent<{ listingId: string }> {}

/** A host placed a listing on the map, or moved it: the place is the one the listing has from then on. */
export class ListingLocatedEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the window a stay may start in: how much notice it needs and how far ahead it may start. */
export class BookingWindowSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host set the weekdays a stay may start on, and the weekdays it may end on: the ones a quote given from now on checks. */
export class ArrivalDaysSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host moved a listing into an organisation: from then on it belongs to that organisation, and to no other. */
export class ListingMovedToOrganisationEvent extends DomainEvent<{ listingId: string; organisationId: string }> {}

/** An upheld report suspended a listing: it is no longer bookable, and its host cannot publish it until an administrator reinstates it. */
export class ListingSuspendedByModerationEvent extends DomainEvent<{ listingId: string }> {}

/**
 * An administrator reinstated a listing that moderation suspended: it is published again, with the note that says why, and the
 * administrator who decided it and when (the audit log, feature 67). `at` is an ISO 8601 instant. Its host and title are those the host
 * is told with (ADR 154).
 */
export class ListingReinstatedEvent extends DomainEvent<{
  listingId: string;
  note: string;
  adminId: string;
  at: string;
  hostId: string;
  title: string;
}> {}

/**
 * The upheld decision that suspended a listing by moderation was reversed on appeal (ADR 154): it is published again, found and booked
 * as before, as a reinstatement makes it. Moderation told its host; nothing is told here.
 */
export class ListingModerationSuspensionLiftedEvent extends DomainEvent<{ listingId: string }> {}

/**
 * An administrator verified a listing: it is where it says it is, as the note says it was checked, and the administrator who
 * did it and when (the audit log, feature 67). `at` is an ISO 8601 instant. A change of address undoes it, and writes no entry.
 */
export class ListingVerifiedEvent extends DomainEvent<{
  listingId: string;
  note: string;
  adminId: string;
  at: string;
}> {}

/** A host, or a manager of its organisation, set the registration number of the listing. */
export class RegistrationNumberSetEvent extends DomainEvent<{ listingId: string }> {}

/** A host, or a manager of its organisation, wrote a listing's title and description in a language. */
export class ListingTranslatedEvent extends DomainEvent<{ listingId: string; language: string }> {}

/** A host, or a manager of its organisation, made another language the listing's default: its own text is that language's now. */
export class ListingDefaultLanguageSetEvent extends DomainEvent<{ listingId: string; language: string }> {}

/** A host, or a manager of its organisation, set the currency the listing is priced in: every amount of it is in it now (ADR 86). */
export class ListingCurrencySetEvent extends DomainEvent<{ listingId: string; currency: string }> {}

/**
 * A host, or a manager of its organisation, sent a document for the listing's verification: its identity or a proof of the home
 * (feature 106). The document's bytes are kept apart under `documentId`, with this fact; `replacedDocumentId` is the document of the
 * same kind it replaces, whose bytes are gone, or `null`.
 */
export class VerificationDocumentSentEvent extends DomainEvent<{
  listingId: string;
  documentId: string;
  kind: string;
  replacedDocumentId: string | null;
}> {}

/** A host asked for the verification of a listing, with a document of each kind sent (feature 106). `at` is an ISO 8601 instant. */
export class ListingVerificationRequestedEvent extends DomainEvent<{ listingId: string; at: string }> {}

/**
 * An administrator refused a listing's verification request, with the reason the host reads, and who decided it and when, for the
 * audit log (feature 67). `at` is an ISO 8601 instant. The host may ask again with other documents.
 */
export class ListingVerificationRefusedEvent extends DomainEvent<{
  listingId: string;
  reason: string;
  adminId: string;
  at: string;
}> {}

/**
 * The documents of a verification request were discarded at the decision, verified or refused (feature 106): their bytes are gone,
 * in the same transaction as the decision, and only the administrator's note or reason stays.
 */
export class VerificationDocumentsDiscardedEvent extends DomainEvent<{ listingId: string; documentIds: string[] }> {}

/**
 * A host, or a manager of its organisation, added a photo to a listing (feature listing-photos): its bytes are in the object store
 * under `key`, written in the same transaction as this fact, and it is the last of the listing's photos.
 */
export class ListingPhotoAddedEvent extends DomainEvent<{ listingId: string; photoId: string; key: string }> {}

/** A host, or a manager of its organisation, put the photos of a listing in a new order: `photoIds` is the order, the first the cover. */
export class ListingPhotosReorderedEvent extends DomainEvent<{ listingId: string; photoIds: string[] }> {}

/**
 * A host, or a manager of its organisation, removed a photo from a listing (feature listing-photos): the listing no longer shows it,
 * and a reaction of Listings removes the object `key` from the store, after this fact is durable.
 */
export class ListingPhotoRemovedEvent extends DomainEvent<{ listingId: string; photoId: string; key: string }> {}

/**
 * A listing was kept out of the search on its own: it became a unit of a room type, searched in its place (ADR 109). Nothing else of
 * the listing changed.
 */
export class ListingUnlistedEvent extends DomainEvent<{ listingId: string }> {}

/** A listing is searched on its own again: it is a unit of no room type any more (ADR 109). */
export class ListingRelistedEvent extends DomainEvent<{ listingId: string }> {}

/**
 * The host, or a manager of its organisation, opened an upload link for the listing (ADR 130): whoever holds it adds photos until
 * `expiresAt`. The secret is never part of the fact.
 */
export class PhotoUploadLinkOpenedEvent extends DomainEvent<{ listingId: string; expiresAt: string }> {}

/** The listing's upload link was closed by its host, or replaced by a newer one (ADR 130). */
export class PhotoUploadLinkClosedEvent extends DomainEvent<{ listingId: string }> {}

/**
 * A host made a listing an event venue, or a home again (`venue: false`, every other field empty): the people it receives, those it
 * sleeps, the events it takes and the deposit asked, in the listing's currency's minor unit (the event-venues storm).
 */
export class EventVenueSetEvent extends DomainEvent<{
  listingId: string;
  venue: boolean;
  attendees: number | null;
  sleeps: number | null;
  eventTypes: string[];
  deposit: number | null;
}> {}
