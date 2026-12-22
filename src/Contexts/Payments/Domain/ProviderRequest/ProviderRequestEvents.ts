import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator released a request held for more than 23 hours with no certain answer (ADR 206): they saw at the provider that it
 * did nothing, and the request may be sent again under its key, which the provider no longer holds. At `at` (ISO 8601).
 */
export class ProviderRequestReleasedEvent extends DomainEvent<{ key: string; adminId: string; at: string }> {}
