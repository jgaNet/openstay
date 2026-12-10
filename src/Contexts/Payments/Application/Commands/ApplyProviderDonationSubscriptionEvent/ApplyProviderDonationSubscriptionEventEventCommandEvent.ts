import { CommandEvent } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * Applies a subscription webhook of the provider to a monthly donation's subscription (ADR 139): a month taken, or the subscription
 * ended. It is a command of its own, beside the donation's and the booking's, so each keeps its own rule.
 */
export class ApplyProviderDonationSubscriptionEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
