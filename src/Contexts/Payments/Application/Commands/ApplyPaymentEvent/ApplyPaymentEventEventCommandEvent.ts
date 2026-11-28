import { CommandEvent } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * Applies a payment webhook of the provider (`payment.succeeded`, `payment.failed`) to the payment under way it is about. It is a
 * command of its own, beside the one that applies the payout accounts' webhooks, so that each keeps its own rule (ADR 32, ADR 31).
 */
export class ApplyPaymentEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
