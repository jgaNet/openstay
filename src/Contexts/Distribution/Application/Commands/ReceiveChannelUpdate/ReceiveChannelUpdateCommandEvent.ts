import { CommandEvent } from '@Architecture/Domain';

import { ChannelUpdate } from '@Contexts/Distribution/Domain/Connection/ChannelUpdate';

/**
 * Hands Distribution what the channel manager (`channel`) sent, one update per property it speaks of, already held by its signature and read into Distribution's words at the
 * transport (IChannelUpdates).
 */
export class ReceiveChannelUpdateCommandEvent extends CommandEvent<{ channel: string; updates: ChannelUpdate[] }> {}
