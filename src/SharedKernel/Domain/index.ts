/**
 * The shared kernel, in the DDD sense: the small part of the domain model every context
 * agrees on. Three things today, an Email, the Roles and the Amenities a place may offer; the
 * published contracts between contexts are next door in Application/IntegrationEvents.
 */
export * from './Amenities';
export * from './Email';
export * from './Role';
export * from './ListingCaller';
export * from './RegistrationPattern';
export * from './Money';
export * from './LanguageTag';
