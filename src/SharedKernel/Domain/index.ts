/**
 * The shared kernel, in the DDD sense: the small part of the domain model every context
 * agrees on. An Email, the Roles and the amenities a place may offer; the published contracts
 * between contexts are next door in Application/IntegrationEvents.
 */
export * from './Email';
export * from './Role';
export * from './Amenities';
