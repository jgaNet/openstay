import { IResult } from '@Architecture/Domain';

/** A point an address was found at, in degrees, and the town and the postal code the geocoder names for it, when it names them. */
export interface GeocodedAddress {
  latitude: number;
  longitude: number;
  city: string | null;
  postalCode: string | null;
}

/**
 * Where an address is: the port placing a listing from its address goes through, named for what it decides. Given the address a
 * host wrote and the listing's country (ISO 3166-1 alpha-2), it answers the point it is at; the listing then validates the point as
 * any other. An address it cannot place is `AddressNotFound`; a country it does not cover, or a geocoder that did not answer, is
 * `GeocodingUnavailable`, and the host can still give the latitude and the longitude.
 */
export interface IAddressGeocoder {
  locate(address: string, country: string): Promise<IResult<GeocodedAddress>>;
}
