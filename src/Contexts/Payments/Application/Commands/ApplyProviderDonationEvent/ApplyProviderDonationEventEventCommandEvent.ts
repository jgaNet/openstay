import { CommandEvent } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * Applies a payment webhook of the provider to a donation's payment, when the provider's payment is one Port Ouvert asked for a donation
 * (feature 80). It is a command of its own, beside the one that applies a booking's payment, so each keeps its own rule.
 */
export class ApplyProviderDonationEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
