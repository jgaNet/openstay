import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  collectsTouristTaxByDefault,
  isOutsideChannel,
  OUTSIDE_CHANNELS,
  OutsideChannel,
} from '@Contexts/Booking/Domain/OutsideStay/OutsideChannel';
import { ChannelTouristTaxView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { InvalidOutsideChannel } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayExceptions';

import { ChannelTouristTaxSetEvent } from './HostChannelsEvents';

export interface HostChannelsSnapshot {
  id: string;
  hostId: string;
  /** What the host said of each channel, by channel; a channel they said nothing of is not here. */
  collectsTouristTax: Partial<Record<OutsideChannel, boolean>>;
  version: number;
}

/**
 * What a host says of the channels they let through (the outside-stays storm): once per channel, whether it collects the tourist tax for
 * them. Airbnb does until the host says otherwise; every other channel does not. The nights of the stays whose channel does not collect it
 * are the tax the host has to declare.
 */
export class HostChannels extends AggregateRoot {
  readonly #hostId: string;
  readonly #collects: Map<OutsideChannel, boolean>;

  private constructor(id: Id, hostId: string, collects: Map<OutsideChannel, boolean>, version: number) {
    super(id, version);
    this.#hostId = hostId;
    this.#collects = collects;
  }

  /** The channels of a host who has said nothing of them yet. Records nothing. */
  static forHost(hostId: string): HostChannels {
    return new HostChannels(Id.generate(), hostId, new Map(), 0);
  }

  /** Rebuilds them from storage. Records nothing; a channel it does not know is corrupted storage. */
  static fromSnapshot(snapshot: HostChannelsSnapshot): HostChannels {
    const collects = new Map<OutsideChannel, boolean>();
    for (const [channel, value] of Object.entries(snapshot.collectsTouristTax)) {
      if (!isOutsideChannel(channel) || typeof value !== 'boolean')
        throw new Error(`Corrupted host channel ${channel}`);
      collects.set(channel, value);
    }
    return new HostChannels(new Id(snapshot.id), snapshot.hostId, collects, snapshot.version);
  }

  get hostId(): string {
    return this.#hostId;
  }

  /** Whether the channel collects the tourist tax for the host: what they said, else airbnb does and no other; a channel not said does not. */
  collectsTouristTax(channel: OutsideChannel | null): boolean {
    if (channel === null) return false;
    return this.#collects.get(channel) ?? collectsTouristTaxByDefault(channel);
  }

  /**
   * The host says whether a channel collects the tourist tax for them; a channel that is not one of the list is refused by its name.
   * Records ChannelTouristTaxSet when it changed.
   */
  setTouristTax(channel: unknown, collects: boolean): IResult<undefined> {
    if (!isOutsideChannel(channel)) return Result.fail(new InvalidOutsideChannel(channel));
    const before = this.collectsTouristTax(channel);
    this.#collects.set(channel, collects);
    if (before !== collects) this.record(ChannelTouristTaxSetEvent.set({ hostId: this.#hostId, channel, collects }));
    return Result.ok();
  }

  /** Every channel, in the list's order, with whether it collects the tourist tax for the host. */
  touristTaxes(): ChannelTouristTaxView[] {
    return OUTSIDE_CHANNELS.map(channel => ({ channel, collects: this.collectsTouristTax(channel) }));
  }

  toSnapshot(): HostChannelsSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      collectsTouristTax: Object.fromEntries(this.#collects) as Partial<Record<OutsideChannel, boolean>>,
      version: this.version,
    };
  }
}
