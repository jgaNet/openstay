import { CommandEvent } from '@Architecture/Domain';

import { ApplyProviderEventPayload } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * The provider's payment word, by webhook: a payment.succeeded or payment.failed, applied to the booking's payment (ADR 32). It is
 * the same route as the provider's other events; the webhook sends each kind to the command that owns it.
 */
export class ApplyPaymentEventCommandEvent extends CommandEvent<ApplyProviderEventPayload> {}
