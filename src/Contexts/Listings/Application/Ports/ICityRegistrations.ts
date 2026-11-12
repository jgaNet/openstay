/** A city's registration rule as Regulations answers it: `required` and the `pattern` the number matches, `null` when none. */
export interface CityRegistrationRead {
  required: boolean;
  pattern: string | null;
}

/**
 * Whether the city of a listing requires a registration number, and its format: the one fact publishing a listing needs about its city,
 * and Regulations' business. Listings asks when a listing is published, and only then; the answer comes from an adapter over Regulations'
 * read model.
 */
export interface ICityRegistrations {
  registrationOf(city: string): Promise<CityRegistrationRead>;
}
