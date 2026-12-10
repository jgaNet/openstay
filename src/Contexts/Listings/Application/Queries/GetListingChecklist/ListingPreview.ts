import { AMENITIES } from '@SharedKernel/Domain/Amenities';

import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { CityTouristTaxRead } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';

import { ChecklistTexts, PreviewTexts } from './ChecklistTexts';

/**
 * What the host is shown before they approve the publication: the listing as a traveller will read it, in a few lines the assistant
 * shows as they are (`summary`, Markdown, in the checklist's language), the cover photo, and the page of the site that shows it as
 * travellers will see it, which the host opens while signed in (`url`). Amounts are formatted in the listing's currency; nothing is
 * decided here, every value is the listing's.
 */
export interface ListingPreviewView {
  url: string;
  coverPhoto: string | null;
  summary: string;
}

export function previewOf(
  listing: ListingView,
  cityTax: CityTouristTaxRead | null,
  texts: ChecklistTexts,
  url: string,
): ListingPreviewView {
  const P = texts.preview;
  const money = (cents: number) => moneyOf(cents, listing.currency, P.locale);
  const yesNo = (allowed: boolean) => (allowed ? P.yes : P.no);
  const counts = (['guests', 'bedrooms', 'beds', 'bathrooms'] as const)
    .map(key => [key, key === 'guests' ? listing.capacity : listing[key]] as const)
    .filter((entry): entry is readonly [keyof PreviewTexts['counts'], number] => entry[1] !== null)
    .map(([key, n]) => `${n} ${P.counts[key][n > 1 ? 1 : 0]}`)
    .join(' · ');
  const amenities = AMENITIES.filter(each => listing.amenities.includes(each)).map(each => texts.amenities[each]);
  const settings = Object.keys(texts.settingLabels)
    .filter(each => listing.settings.includes(each))
    .map(each => texts.settingLabels[each]);
  const cover = listing.photos[0]?.url ?? null;
  const rules = listing.houseRules;

  const lines = [
    `**${listing.title}** · ${listing.city}`,
    counts,
    '',
    listing.description.trim() || P.noDescription,
    '',
    ...(listing.free || listing.nightlyPrice === null
      ? [`- ${fill(P.free, { max: String(listing.freeMaxNights ?? '') })}`]
      : [
          `- ${fill(P.price, { nightly: money(listing.nightlyPrice), cleaning: money(listing.cleaningFee) })}`,
          `- ${taxLine(listing, cityTax, P, money)}`,
        ]),
    `- ${fill(P.terms, {
      policy: texts.policies[listing.cancellationPolicy] ?? listing.cancellationPolicy,
      mode: P.modes[listing.bookingMode] ?? listing.bookingMode,
      min: String(listing.minNights),
      max: String(listing.maxNights),
    })}`,
    `- ${fill(P.rules, {
      in: rules.checkInFrom,
      out: rules.checkOutBefore,
      pets: yesNo(rules.pets),
      smoking: yesNo(rules.smoking),
      events: yesNo(rules.events),
    })}`,
    `- ${amenities.length ? fill(P.amenities, { list: amenities.join(', ') }) : P.noAmenities}`,
    ...(settings.length ? [`- ${fill(P.settings, { list: settings.join(', ') })}`] : []),
    `- ${cover ? fill(P.photos, { n: String(listing.photos.length), cover }) : P.noPhotos}`,
    ...(listing.registrationNumber ? [`- ${fill(P.registration, { number: listing.registrationNumber })}`] : []),
    ...(listing.visibility === 'listed' || listing.visibility === 'unlisted'
      ? [`- ${fill(P.visibility, { visibility: texts.visibilities[listing.visibility] })}`]
      : []),
    '',
    fill(P.link, { url }),
  ];
  return { url, coverPhoto: cover, summary: lines.join('\n') };
}

function taxLine(
  listing: ListingView,
  cityTax: CityTouristTaxRead | null,
  P: PreviewTexts,
  money: (cents: number) => string,
): string {
  if (cityTax?.kind === 'per-guest-night') return fill(P.taxCityAmount, { amount: money(cityTax.amount) });
  if (cityTax?.kind === 'percent')
    return fill(P.taxCityPercent, { percent: String(cityTax.percent), cap: money(cityTax.capPerGuestNight) });
  return listing.touristTax > 0 ? fill(P.taxHost, { amount: money(listing.touristTax) }) : P.taxNone;
}

/** An amount in the minor unit of its currency, as a reader of `locale` writes it (two digits for the euro, none for the yen). */
function moneyOf(minor: number, currency: string, locale: string): string {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

const fill = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
