import { Exception } from '@Architecture/Domain';
import { AMENITIES } from '@SharedKernel/Domain/Amenities';

import { ListingStatus } from './ListingStatus';

/** The refusals of the Listing aggregate: one class per rule, so that a client can act on each differently. */
export class InvalidTitle extends Exception {
  constructor(title: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTitle',
      message: 'The title has 1 to 100 characters, and is not only spaces',
      context: { title },
    });
  }
}

export class InvalidCity extends Exception {
  constructor(city: unknown) {
    super({ service: 'Listings', type: 'InvalidCity', message: 'The city is not blank', context: { city } });
  }
}

/** A country is one of the codes Akoste lists, in capitals: any other code, or one in lower case, is refused. */
export class InvalidCountry extends Exception {
  constructor(country: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCountry',
      message: 'The country is one of AT, BE, CH, DE, ES, FR, GB, IE, IT, JP, LU, NL, PT or US, in capitals',
      context: { country },
    });
  }
}

/** A time zone that is not one of the tz database's, by its name (`Europe/Paris`). */
export class InvalidTimeZone extends Exception {
  constructor(timeZone: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTimeZone',
      message: 'The time zone is a name of the tz database, such as Europe/Paris or America/New_York',
      context: { timeZone },
    });
  }
}

/** Local tips that are not text of 1 to 4,000 characters. */
export class InvalidLocalTips extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidLocalTips',
      message: 'The local tips are text of 1 to 4,000 characters',
    });
  }
}

/** Arrival instructions that are not text of 1 to 2,000 characters. */
export class InvalidArrivalInstructions extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidArrivalInstructions',
      message: 'The arrival instructions are text of 1 to 2,000 characters',
    });
  }
}

export class InvalidCapacity extends Exception {
  constructor(capacity: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCapacity',
      message: 'The capacity is a whole number of guests, from 1 to 16',
      context: { capacity },
    });
  }
}

export class InvalidNightlyPrice extends Exception {
  constructor(nightlyPrice: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidNightlyPrice',
      message: 'The nightly price is a whole number of cents, at least 100',
      context: { nightlyPrice },
    });
  }
}

export class InvalidCleaningFee extends Exception {
  constructor(cleaningFee: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCleaningFee',
      message: 'The cleaning fee is a whole number of cents, 0 or more',
      context: { cleaningFee },
    });
  }
}

export class InvalidCancellationPolicy extends Exception {
  constructor(cancellationPolicy: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCancellationPolicy',
      message: 'The cancellation policy is flexible, moderate or strict',
      context: { cancellationPolicy },
    });
  }
}

/** Only an account that is a host may draft a listing. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotAHost', message: 'Only a host may draft a listing' });
  }
}

/** Only the host of a listing changes it. */
export class NotYourListing extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotYourListing', message: 'Only the host of a listing changes it' });
  }
}

export class ListingIsArchived extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingIsArchived', message: 'The listing is archived and changes no more' });
  }
}

export class ListingCannotBePublished extends Exception {
  constructor(status: ListingStatus) {
    super({
      service: 'Listings',
      type: 'ListingCannotBePublished',
      message: 'Only a draft or a suspended listing can be published',
      context: { status },
    });
  }
}

export class ListingCannotBeSuspended extends Exception {
  constructor(status: ListingStatus) {
    super({
      service: 'Listings',
      type: 'ListingCannotBeSuspended',
      message: 'Only a published listing can be suspended',
      context: { status },
    });
  }
}

/** A stay limit is a whole number of nights, from 1 to 365. */
export class InvalidStayLimit extends Exception {
  constructor(which: 'minNights' | 'maxNights', value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidStayLimit',
      message: `The ${which} is a whole number of nights, from 1 to 365`,
      context: { [which]: value },
    });
  }
}

/** The tourist tax is a whole number of cents per guest and per night, 0 or more. */
export class InvalidTouristTax extends Exception {
  constructor(perGuestPerNight: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTouristTax',
      message: 'The tourist tax is a whole number of cents per guest and per night, 0 or more',
      context: { perGuestPerNight },
    });
  }
}

/** A listing is booked instantly or on request, and no other way. */
export class UnknownVisibility extends Exception {
  constructor(visibility: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownVisibility',
      message: 'A listing is listed or unlisted',
      context: { visibility },
    });
  }
}

export class InvalidBookingMode extends Exception {
  constructor(mode: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidBookingMode',
      message: 'A listing is booked instant or request',
      context: { mode },
    });
  }
}

/** The shortest stay is not above the longest. */
export class StayLimitsInverted extends Exception {
  constructor(minNights: unknown, maxNights: unknown) {
    super({
      service: 'Listings',
      type: 'StayLimitsInverted',
      message: 'The shortest stay is not longer than the longest',
      context: { minNights, maxNights },
    });
  }
}

/** The amenities of a listing are a list of names, which is the domain's to refuse when it is not one. */
export class InvalidAmenities extends Exception {
  constructor(amenities: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidAmenities',
      message: 'The amenities are a list of names from the list of amenities',
      context: { amenities },
    });
  }
}

/** An amenity outside the fixed list of amenities a listing may offer. */
export class UnknownAmenity extends Exception {
  constructor(amenity: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownAmenity',
      message: `${JSON.stringify(amenity)} is not an amenity a listing may offer: the list is ${AMENITIES.join(', ')}`,
      context: { amenity, amenities: [...AMENITIES] },
    });
  }
}

/** The same amenity named twice in the list a host declares. */
export class RepeatedAmenity extends Exception {
  constructor(amenity: unknown) {
    super({ service: 'Listings', type: 'RepeatedAmenity', message: 'An amenity is named once', context: { amenity } });
  }
}

/** The settings of a listing are a list of names, which is the domain's to refuse when it is not one. */
export class InvalidSettings extends Exception {
  constructor(settings: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidSettings',
      message: 'The settings are a list of names from the list of settings',
      context: { settings },
    });
  }
}

/** A setting outside the list a listing may be described by: the shared one (ADR 122) and the accepted ones (ADR 124). */
export class UnknownSetting extends Exception {
  constructor(setting: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownSetting',
      message: `${JSON.stringify(setting)} is not a setting a listing may be described by: the list is GET /listing-settings`,
      context: { setting },
    });
  }
}

/** The same setting named twice in the list a host declares. */
export class RepeatedSetting extends Exception {
  constructor(setting: unknown) {
    super({ service: 'Listings', type: 'RepeatedSetting', message: 'A setting is named once', context: { setting } });
  }
}

/** A house rule that says whether pets, smoking or events are allowed is yes or no. */
export class InvalidHouseRule extends Exception {
  constructor(rule: string, value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidHouseRule',
      message: 'Pets, smoking and events are each allowed or not, a yes or a no',
      context: { rule, value },
    });
  }
}

/** A time of arrival or departure is HH:MM, from 00:00 to 23:59. */
export class InvalidTime extends Exception {
  constructor(field: string, value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTime',
      message: 'A time is HH:MM, from 00:00 to 23:59',
      context: { field, value },
    });
  }
}

/** The latitude of a listing's place is a number of degrees from −90 to 90. */
export class InvalidPostalCode extends Exception {
  constructor(postalCode: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidPostalCode',
      message: 'A postal code is 2 to 10 letters, digits, spaces or hyphens, with at least one digit',
      context: { postalCode },
    });
  }
}

export class InvalidLatitude extends Exception {
  constructor(latitude: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidLatitude',
      message: 'The latitude is a number of degrees, from -90 to 90',
      context: { latitude },
    });
  }
}

/** The longitude of a listing's place is a number of degrees from −180 to 180. */
export class InvalidLongitude extends Exception {
  constructor(longitude: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidLongitude',
      message: 'The longitude is a number of degrees, from -180 to 180',
      context: { longitude },
    });
  }
}

/** The notice a stay needs is a whole number of days from 0 to 30. */
export class InvalidNoticeDays extends Exception {
  constructor(value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidNoticeDays',
      message: 'The notice a stay needs is a whole number of days from 0 to 30',
      context: { minNoticeDays: value },
    });
  }
}

/** A stay may start a whole number of days from 1 to 730 ahead. */
export class InvalidAdvanceDays extends Exception {
  constructor(value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidAdvanceDays',
      message: 'A stay may start a whole number of days from 1 to 730 ahead',
      context: { maxAdvanceDays: value },
    });
  }
}

/** The notice a stay needs is no longer than the days ahead it may start. */
export class NoticeLongerThanAdvance extends Exception {
  constructor(minNoticeDays: number, maxAdvanceDays: number) {
    super({
      service: 'Listings',
      type: 'NoticeLongerThanAdvance',
      message: 'The notice a stay needs is no longer than the days ahead it may start',
      context: { minNoticeDays, maxAdvanceDays },
    });
  }
}

/** The days a stay may start on, or end on, are a non-empty list of weekdays. */
export class InvalidArrivalDays extends Exception {
  constructor(value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidArrivalDays',
      message: 'The days a stay may start on, or end on, are a list of at least one weekday',
      context: { days: value },
    });
  }
}

/** A day of the week is one of the seven, from monday to sunday. */
export class UnknownWeekday extends Exception {
  constructor(value: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownWeekday',
      message: 'A day of the week is one of monday to sunday',
      context: { weekday: value },
    });
  }
}

/** A listing moves into an organisation only when the caller owns it: an organisation they do not own, or none, is refused alike. */
export class NotYourOrganisation extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NotYourOrganisation',
      message: 'Only the owner of an organisation moves a listing into it',
    });
  }
}

/** A listing belongs to one organisation at most: one already in an organisation is refused a second. */
export class ListingAlreadyInOrganisation extends Exception {
  constructor(organisationId: string) {
    super({
      service: 'Listings',
      type: 'ListingAlreadyInOrganisation',
      message: 'The listing already belongs to an organisation',
      context: { organisationId },
    });
  }
}

/** A listing an upheld report suspended is not published again by its host or a manager: only an administrator reinstates it. */
export class ListingIsSuspendedByModeration extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingIsSuspendedByModeration',
      message: 'The listing is suspended by moderation, and only an administrator reinstates it',
    });
  }
}

/** Only a listing suspended by moderation is reinstated: one suspended by its host, or not suspended, is refused. */
export class ListingNotSuspendedByModeration extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingNotSuspendedByModeration',
      message: 'Only a listing suspended by moderation is reinstated',
    });
  }
}

/** The note that reinstates a listing is 1 to 500 characters. */
export class InvalidReinstatementNote extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidReinstatementNote',
      message: 'A note is 1 to 500 characters',
      context: { length },
    });
  }
}

/** A verified listing is not verified again: its verification stands until its address changes. */
export class ListingAlreadyVerified extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingAlreadyVerified', message: 'The listing is verified already' });
  }
}

/** The note that verifies a listing is 1 to 500 characters. */
export class InvalidVerificationNote extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidVerificationNote',
      message: 'A note is 1 to 500 characters',
      context: { length },
    });
  }
}

export class InvalidRegistrationNumber extends Exception {
  constructor(number: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidRegistrationNumber',
      message: 'The registration number has 1 to 50 characters, and is not only spaces',
      context: { number },
    });
  }
}

/** The city requires a registration number and the listing has none, so it cannot be published. */
export class RegistrationNumberRequired extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'RegistrationNumberRequired',
      message: 'The city requires a registration number, and the listing has none',
    });
  }
}

/** The listing's registration number does not match the format its city requires, so it cannot be published. */
export class RegistrationNumberDoesNotMatch extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'RegistrationNumberDoesNotMatch',
      message: 'The registration number does not match the format its city requires',
    });
  }
}

/** The city's rule is not one this context can apply: a number is required without a format, or the format is not a regular expression. */
export class InvalidCityRegistrationRule extends Exception {
  constructor(rule: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCityRegistrationRule',
      message: 'The city registration rule is a required flag with a pattern that is a regular expression',
      context: { rule },
    });
  }
}

/** A language is a tag of two or three letters, optionally a dash and a two-letter region: `en`, `fr`, `en-GB`, `pt-BR`. */
export class InvalidLanguage extends Exception {
  constructor(language: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidLanguage',
      message:
        'A language is a tag of two or three letters, optionally a dash and a two-letter region, such as en, fr or pt-BR',
      context: { language },
    });
  }
}

/** A listing's description has 0 to 5,000 characters. */
export class InvalidDescription extends Exception {
  constructor(description: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidDescription',
      message: 'The description has 0 to 5,000 characters',
      context: { length: typeof description === 'string' ? [...description].length : null },
    });
  }
}

/** A listing becomes default in a language only once it has a text in it: the text is written first. */
export class NoTextInLanguage extends Exception {
  constructor(language: string) {
    super({
      service: 'Listings',
      type: 'NoTextInLanguage',
      message: 'The listing has no text in that language: write its title and description there first',
      context: { language },
    });
  }
}

export class ListingCurrencyIsCommitted extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingCurrencyIsCommitted',
      message: 'The listing has a booking or a quote still valid: its currency changes no more',
    });
  }
}

/** A verification document is the host's identity or a proof of the home, and no other kind (feature 106). */
export class InvalidVerificationDocumentKind extends Exception {
  constructor(kind: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidVerificationDocumentKind',
      message: 'A verification document is of kind identity or home',
      context: { kind },
    });
  }
}

/** A verification document's name is 1 to 200 characters. */
export class InvalidVerificationDocumentName extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidVerificationDocumentName',
      message: 'A document name is 1 to 200 characters',
      context: { length },
    });
  }
}

/** A verification document is 1 byte to 5 MB. */
export class InvalidVerificationDocumentSize extends Exception {
  constructor(size: number) {
    super({
      service: 'Listings',
      type: 'InvalidVerificationDocumentSize',
      message: 'A document is 1 byte to 5 MB',
      context: { size },
    });
  }
}

/** A verification document is a PDF, a JPEG or a PNG, read from its first bytes. */
export class UnsupportedVerificationDocumentType extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'UnsupportedVerificationDocumentType',
      message: 'A document is a PDF, a JPEG or a PNG',
    });
  }
}

/** A verification is asked for with one document of each kind: a kind not sent refuses the request. */
export class VerificationDocumentMissing extends Exception {
  constructor(kind: string) {
    super({
      service: 'Listings',
      type: 'VerificationDocumentMissing',
      message: 'A verification request needs a document of each kind: identity and home',
      context: { kind },
    });
  }
}

/** One verification request is pending at a time on a listing: a second request, or a document sent meanwhile, is refused. */
export class VerificationRequestPending extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'VerificationRequestPending',
      message: 'A verification request is pending on the listing already',
    });
  }
}

/** Only a pending verification request is refused: a listing with none is left as it is. */
export class VerificationRequestNotPending extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'VerificationRequestNotPending',
      message: 'No verification request is pending on the listing',
    });
  }
}

/** The reason that refuses a verification request is 1 to 500 characters. */
export class InvalidVerificationRefusalReason extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidVerificationRefusalReason',
      message: 'A reason is 1 to 500 characters',
      context: { length },
    });
  }
}

/** A photo's name is 1 to 200 characters (feature listing-photos). */
export class InvalidPhotoName extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidPhotoName',
      message: 'A photo name is 1 to 200 characters',
      context: { length },
    });
  }
}

/** A photo is 1 byte to 10 MB (feature listing-photos). */
export class InvalidPhotoSize extends Exception {
  constructor(size: number) {
    super({
      service: 'Listings',
      type: 'InvalidPhotoSize',
      message: 'A photo is 1 byte to 10 MB',
      context: { size },
    });
  }
}

/** A photo is a JPEG, a PNG or a WebP, read from its first bytes: a HEIC, a PDF or anything else is refused (feature listing-photos). */
export class UnsupportedPhotoType extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'UnsupportedPhotoType',
      message: 'A photo is a JPEG, a PNG or a WebP',
    });
  }
}

/** A listing has twenty photos at most (feature listing-photos). */
export class TooManyPhotos extends Exception {
  constructor(max: number) {
    super({
      service: 'Listings',
      type: 'TooManyPhotos',
      message: `A listing has ${max} photos at most`,
      context: { max },
    });
  }
}

/** A new order of the photos names each photo of the listing once, and no other (feature listing-photos). */
export class InvalidPhotoOrder extends Exception {
  constructor(photoIds: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidPhotoOrder',
      message: 'The order names each photo of the listing once, and no other',
      context: { photoIds },
    });
  }
}

/** The photo named is not one of the listing's (feature listing-photos). */
export class PhotoNotFound extends Exception {
  constructor(photoId: string) {
    super({
      service: 'Listings',
      type: 'PhotoNotFound',
      message: 'The listing has no such photo',
      context: { photoId },
    });
  }
}

/** A count of rooms (bedrooms, beds, bathrooms) is a whole number from 0 to 50. */
export class InvalidRoomCount extends Exception {
  constructor(field: string, value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidRoomCount',
      message: `The number of ${field} is a whole number from 0 to 50, not ${JSON.stringify(value)}`,
      context: { field, value },
    });
  }
}

/** An upload link's secret is a run of at least 32 letters and digits, drawn at random (ADR 130). */
export class InvalidPhotoUploadLink extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidPhotoUploadLink',
      message: 'An upload link is a run of at least 32 letters and digits',
    });
  }
}

/** No listing ever opened this upload link (ADR 130). */
export class PhotoUploadLinkNotFound extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'PhotoUploadLinkNotFound',
      message: 'This upload link does not exist',
    });
  }
}

/** The upload link was closed by the host, or replaced by a newer one (ADR 130): the host's assistant opens another. */
export class PhotoUploadLinkClosed extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'PhotoUploadLinkClosed',
      message: 'This upload link was closed or replaced by a newer one; ask your assistant for a new link',
    });
  }
}

/** The upload link is valid thirty minutes from when it was opened (ADR 130): the host's assistant opens another. */
export class PhotoUploadLinkExpired extends Exception {
  constructor(expiresAt: string) {
    super({
      service: 'Listings',
      type: 'PhotoUploadLinkExpired',
      message: 'This upload link has expired; ask your assistant for a new link',
      context: { expiresAt },
    });
  }
}

/** An import names one file at least and twenty at most, each with its id (feature import-listing-photos). */
export class InvalidPhotoImport extends Exception {
  constructor(reason: string) {
    super({
      service: 'Listings',
      type: 'InvalidPhotoImport',
      message: 'An import names 1 to 20 files, each with its id and an address to read it from',
      context: { reason },
    });
  }
}

/** A photo is 12,000 pixels a side and 50 million pixels at most, read before it is decoded (feature import-listing-photos). */
export class InvalidPhotoDimensions extends Exception {
  constructor(width: number, height: number) {
    super({
      service: 'Listings',
      type: 'InvalidPhotoDimensions',
      message: 'A photo is 12,000 pixels a side and 50 million pixels at most',
      context: { width, height },
    });
  }
}

/** A file whose first bytes say it is a photo, but that does not decode as one: corrupted or truncated (feature import-listing-photos). */
export class InvalidPhotoContent extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidPhotoContent',
      message: 'The file is not a readable image; it may be corrupted or incomplete',
    });
  }
}

/** The longest free stay a host sets is a whole number of nights from 1 to 14 (the free-hosting storm). */
export class InvalidFreeStayLength extends Exception {
  constructor(maxNights: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidFreeStayLength',
      message: 'The longest free stay is a whole number of nights from 1 to 14',
      context: { maxNights },
    });
  }
}

/** A paid listing has a nightly price: it is published, or made paid again, only once it has one (the free-hosting storm). */
export class NightlyPriceMissing extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NightlyPriceMissing',
      message: 'A paid listing needs a nightly price',
      context: {},
    });
  }
}

/** A free listing is always booked on request: its host accepts or declines each stay (the free-hosting storm). */
export class FreeListingIsOnRequest extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'FreeListingIsOnRequest',
      message: 'A free listing is always booked on request',
      context: {},
    });
  }
}

/** A venue receives a whole number of people from 1 to 10,000 (the event-venues storm). */
export class InvalidAttendees extends Exception {
  constructor(attendees: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidAttendees',
      message: 'A venue receives a whole number of people from 1 to 10,000',
      context: { attendees },
    });
  }
}

/** A venue sleeps a whole number of people from 0 to 16 (the event-venues storm). */
export class InvalidSleepers extends Exception {
  constructor(sleeps: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidSleepers',
      message: 'A venue sleeps a whole number of people from 0 to 16',
      context: { sleeps },
    });
  }
}

/** An event type that is not one of the closed list (the event-venues storm). */
export class UnknownEventType extends Exception {
  constructor(eventType: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownEventType',
      message: 'An event type is one of the list Akoste gives',
      context: { eventType },
    });
  }
}

/** A venue takes one event type at least (the event-venues storm). */
export class NoEventTypeTaken extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NoEventTypeTaken',
      message: 'A venue takes one event type at least',
      context: {},
    });
  }
}

/** A deposit is a whole amount from 0 to 3,000 of the listing's currency, in its minor unit (the event-venues storm). */
export class InvalidDeposit extends Exception {
  constructor(deposit: unknown, max: number) {
    super({
      service: 'Listings',
      type: 'InvalidDeposit',
      message: 'A deposit is a whole amount from 0 to 3,000 of the listing currency',
      context: { deposit, max },
    });
  }
}

/** A venue is never let for free, and a free listing is never a venue (the event-venues storm). */
export class VenueIsNotFree extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'VenueIsNotFree',
      message: 'An event venue is never free',
      context: {},
    });
  }
}

/** A venue is always booked on request (the event-venues storm). */
export class VenueIsOnRequest extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'VenueIsOnRequest',
      message: 'An event venue is always booked on request',
      context: {},
    });
  }
}

/** A listing's history is read by its host side, a traveller who stayed or asked to stay there, and an administrator (ADR 167). */
export class ListingHistoryNotYours extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingHistoryNotYours',
      message: "A listing's history is read by its host, its travellers and the administrators",
    });
  }
}
