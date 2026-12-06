import { Exception } from '@Architecture/Domain';

/** The geocoder found no place for the address the host wrote, or none it is sure enough of. */
export class AddressNotFound extends Exception {
  constructor(address: string) {
    super({
      service: 'Listings',
      type: 'AddressNotFound',
      message: `No place was found for the address ${JSON.stringify(address)}: give the street, the postcode and the town`,
      context: { address },
    });
  }
}

/** No geocoder places addresses in that country, or it did not answer: the latitude and the longitude can be given instead. */
export class GeocodingUnavailable extends Exception {
  constructor(country: string, reason: string) {
    super({
      service: 'Listings',
      type: 'GeocodingUnavailable',
      message: `Addresses in ${country} cannot be placed right now (${reason}): give the latitude and the longitude instead`,
      context: { country, reason },
    });
  }
}
