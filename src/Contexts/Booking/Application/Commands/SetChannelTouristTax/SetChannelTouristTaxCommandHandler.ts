import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { HostChannels } from '@Contexts/Booking/Domain/HostChannels/HostChannels';
import { IHostChannelsRepository } from '@Contexts/Booking/Domain/HostChannels/Ports/IHostChannelsRepository';

import { SetChannelTouristTaxCommandEvent } from './SetChannelTouristTaxCommandEvent';

/**
 * Keeps a host's word on whether a channel collects the tourist tax for them (the outside-stays storm). Only a host has channels: any other
 * account is refused as it is for the dashboard; a channel that is not one of the list is refused by name.
 */
export class SetChannelTouristTaxCommandHandler extends CommandHandler<SetChannelTouristTaxCommandEvent> {
  constructor(
    private readonly channels: IHostChannelsRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: SetChannelTouristTaxCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;
    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const channels = (await this.channels.findByHost(by.data.value)) ?? HostChannels.forHost(by.data.value);
    const set = channels.setTouristTax(payload.channel, payload.collects);
    if (set.isFailure()) return set;

    const saved = await this.channels.save(channels);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(channels, context);
    return Result.ok({ channel: payload.channel, collects: payload.collects });
  }
}
