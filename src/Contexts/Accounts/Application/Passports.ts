import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { StampView, WelcomeView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';
import { IListingPlaces } from '@Contexts/Accounts/Application/Ports/IListingPlaces';
import { IStayAppreciations } from '@Contexts/Accounts/Application/Ports/IStayAppreciations';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';
import { ITravellerStays, TravellerStay } from '@Contexts/Accounts/Application/Ports/ITravellerStays';

/** The statuses of a booking under which its host may read its traveller's passport: a request, and a stay booked (ADR 145). */
const ASKED = new Set<TravellerStay['status']>(['requested', 'confirmed']);

/**
 * Who may read a traveller's passport (ADR 145): the traveller, a host the traveller asked to stay with — the host of one of their
 * bookings requested or confirmed, or a member of the organisation that holds its listing — and an administrator, who moderates its
 * photo. Nobody else: the passport is never public.
 */
export class PassportReaders {
  constructor(
    private readonly stays: ITravellerStays,
    private readonly accounts: IAccountQueries,
    private readonly organisations: IOrganisationQueries,
    private readonly organisationListings: IOrganisationListings,
  ) {}

  async mayRead(readerId: string, travellerId: string): Promise<boolean> {
    if (readerId === travellerId) return true;
    const asked = (await this.stays.staysOf(travellerId)).filter(each => ASKED.has(each.status));
    if (asked.some(each => each.hostId === readerId)) return true;
    if (asked.length > 0) {
      const listings = new Set(asked.map(each => each.listingId));
      for (const organisationId of await this.organisations.findIdsWhereMember(readerId)) {
        const held = await this.organisationListings.listingIdsOf(organisationId);
        if (held.some(each => listings.has(each))) return true;
      }
    }
    return this.accounts.isAdministrator(readerId);
  }

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}

/**
 * The stamps of a passport (ADR 145): one per stay booked and completed — confirmed, and whose last night is past on `today` — with
 * the city and the country of its listing, the month it ended and the appreciation its host gave (ADR 146), the most recent first; and `since`, the month of the first.
 * Derived where they are read, never declared.
 */
export async function stampsOf(
  travellerId: string,
  stays: TravellerStay[],
  sources: { places: IListingPlaces; appreciations: IStayAppreciations },
  today: string,
): Promise<{ stamps: StampView[]; since: string | null }> {
  const completed = stays
    .filter(each => each.status === 'confirmed' && each.checkOut <= today)
    .sort((a, b) => (a.checkOut < b.checkOut ? 1 : a.checkOut > b.checkOut ? -1 : 0));
  const where = await sources.places.placesOf(completed.map(each => each.listingId));
  const said =
    completed.length > 0 ? await sources.appreciations.appreciationsOf(travellerId, today) : new Map<string, string>();
  const stamps = completed.map(each => ({
    bookingId: each.bookingId,
    city: where.get(each.listingId)?.city ?? '',
    country: where.get(each.listingId)?.country ?? null,
    month: each.checkOut.slice(0, 7),
    appreciation: said.get(each.bookingId) ?? null,
  }));
  return { stamps, since: stamps.length > 0 ? stamps[stamps.length - 1].month : null };
}

/** The welcome stamp of a passport (ADR 145): the day it was stamped, or null for an account made before it and not stamped yet. */
export async function welcomeOf(accounts: IAccountQueries, accountId: string): Promise<WelcomeView> {
  const on = await accounts.findWelcomedOn(accountId);
  return on === null ? null : { on };
}

/** The address a passport photo is read at: its id is in it, so a new photo is a new address. */
export function passportPhotoUrl(photoId: string): string {
  return `/accounts/passport-photos/${photoId}`;
}
