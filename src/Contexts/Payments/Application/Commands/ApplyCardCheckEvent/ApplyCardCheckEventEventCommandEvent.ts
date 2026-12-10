import { CommandEvent } from '@Architecture/Domain';

import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/** Applies a card check webhook of the provider to the traveller's card check it names: verified, or its page expired (the free-hosting storm). */
export class ApplyCardCheckEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
