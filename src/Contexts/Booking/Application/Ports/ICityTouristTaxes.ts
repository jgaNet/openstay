import { TouristTaxRate } from '@Contexts/Booking/Domain/OutsideStay/TouristTaxToDeclare';

/**
 * A city's tourist tax rules, each from the day it starts, as an administrator sets them (the outside-stays storm). Regulations holds them;
 * Booking asks in its own words when a host reads the tax they have to declare for the stays taken elsewhere, and an adapter over
 * Regulations' read model answers, as Pricing's port of the same name is answered. Nothing is kept.
 */
export interface ICityTouristTaxes {
  /** The rules of the city (named as search names it, whatever its case), in the order of the day each starts on; `[]` while none is set. */
  ratesOf(city: string): Promise<TouristTaxRate[]>;
}
