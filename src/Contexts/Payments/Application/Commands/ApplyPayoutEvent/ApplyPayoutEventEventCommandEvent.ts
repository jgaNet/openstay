import { CommandEvent } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * Applies a payout webhook of the provider (`payout.paid`, `payout.failed`) to the payout it is about. It is a command of its own,
 * beside the ones that apply the payment and the account webhooks, so that each keeps its own rule (ADR 37).
 */
export class ApplyPayoutEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
