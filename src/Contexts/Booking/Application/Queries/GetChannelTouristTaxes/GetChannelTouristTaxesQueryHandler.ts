import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { HostChannels } from '@Contexts/Booking/Domain/HostChannels/HostChannels';
import { IHostChannelsRepository } from '@Contexts/Booking/Domain/HostChannels/Ports/IHostChannelsRepository';
import { ChannelTouristTaxView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';

export type GetChannelTouristTaxesQuery = Record<string, never>;

/**
 * Every channel a stay taken elsewhere may come through, in the list's order, with whether it collects the tourist tax for the host (the
 * outside-stays storm): what they said, else airbnb does and no other. Only a host reads it.
 */
export class GetChannelTouristTaxesQueryHandler extends QueryHandler<
  IHostChannelsRepository,
  GetChannelTouristTaxesQuery,
  IResult<ChannelTouristTaxView[]>
> {
  constructor(
    channels: IHostChannelsRepository,
    private readonly hosts: IHosts,
  ) {
    super(channels);
  }

  async execute(
    _query: GetChannelTouristTaxesQuery,
    context: ExecutionContext,
  ): Promise<IResult<ChannelTouristTaxView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const channels = (await this.queries.findByHost(by.data.value)) ?? HostChannels.forHost(by.data.value);
    return Result.ok(channels.touristTaxes());
  }
}
