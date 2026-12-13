import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICityTouristTaxes } from '@Contexts/Booking/Application/Ports/ICityTouristTaxes';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { InvalidYear } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { HostChannels } from '@Contexts/Booking/Domain/HostChannels/HostChannels';
import { IHostChannelsRepository } from '@Contexts/Booking/Domain/HostChannels/Ports/IHostChannelsRepository';
import { TouristTaxToDeclare } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';
import {
  TaxedOutsideStay,
  TouristTaxRate,
  touristTaxToDeclare,
} from '@Contexts/Booking/Domain/OutsideStay/TouristTaxToDeclare';

export type GetTouristTaxToDeclareQuery = { year: unknown };

/** The nights of a stay, each YYYY-MM-DD, from its first night up to the day before it ends. */
function nightsOf(checkIn: string, checkOut: string): string[] {
  const range = NightRange.create({ from: checkIn, to: checkOut });
  return range.isSuccess() ? range.data.nights() : [];
}

/**
 * The tourist tax a host has to declare in a year, per city and month (the outside-stays storm): the nights of the stays taken elsewhere
 * whose channel does not collect it, as the host said per channel (airbnb does until they say otherwise, no other channel does), counted
 * when the stay was stayed or stands, with the amount at the city's rate on each night, which Booking asks Regulations for. Apart from the
 * tax Port Ouvert collected, which Payments answers. A year as the host's earnings are asked (YYYY). Only a host reads it.
 */
export class GetTouristTaxToDeclareQueryHandler extends QueryHandler<
  IOutsideStayQueries,
  GetTouristTaxToDeclareQuery,
  IResult<TouristTaxToDeclare[]>
> {
  constructor(
    queries: IOutsideStayQueries,
    private readonly hosts: IHosts,
    private readonly listings: IListingTerms,
    private readonly channels: IHostChannelsRepository,
    private readonly touristTaxes: ICityTouristTaxes,
  ) {
    super(queries);
  }

  async execute(
    query: GetTouristTaxToDeclareQuery,
    context: ExecutionContext,
  ): Promise<IResult<TouristTaxToDeclare[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const { year } = query;
    if (typeof year !== 'string' || !/^\d{4}$/.test(year) || year === '9999') return Result.fail(new InvalidYear(year));
    const next = String(Number(year) + 1).padStart(4, '0');

    const listings = new Map((await this.listings.findByHost(by.data.value)).map(listing => [listing.id, listing]));
    const channels = (await this.channels.findByHost(by.data.value)) ?? HostChannels.forHost(by.data.value);
    const stays: TaxedOutsideStay[] = [];
    for (const stay of await this.queries.ofHostBetween(by.data.value, `${year}-01-01`, `${next}-01-01`)) {
      const listing = listings.get(stay.listingId);
      if (!stay.stayed || !listing) continue;
      stays.push({
        city: listing.city,
        currency: listing.currency,
        channel: stay.channel,
        guests: stay.guests,
        amount: stay.amount,
        amountCurrency: stay.currency,
        nights: nightsOf(stay.checkIn, stay.checkOut),
      });
    }

    const rates = new Map<string, TouristTaxRate[]>();
    for (const city of new Set(stays.map(stay => stay.city))) rates.set(city, await this.touristTaxes.ratesOf(city));
    return Result.ok(
      touristTaxToDeclare(
        stays,
        year,
        channel => channels.collectsTouristTax(channel),
        city => rates.get(city) ?? [],
      ),
    );
  }
}
