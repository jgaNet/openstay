import { requireBoolean, requireObject, requireString } from '../fields';
import { HttpError } from '../http';

/**
 * What a listing allows and when its guests come and go. `checkInFrom` and `checkOutBefore` are `HH:MM` times of the
 * day, from `00:00` to `23:59`. Until its host declares them a listing allows none of pets, smoking and events, and
 * guests arrive from 15:00 and leave before 11:00.
 */
export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

export const DEFAULT_CHECK_IN_FROM = '15:00';
export const DEFAULT_CHECK_OUT_BEFORE = '11:00';

/** The house rules of a listing no host has declared them for. */
export const UNDECLARED_HOUSE_RULES: HouseRules = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: DEFAULT_CHECK_IN_FROM,
  checkOutBefore: DEFAULT_CHECK_OUT_BEFORE,
};

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The house rules a host declares: `pets`, `smoking` and `events` as booleans, and `checkInFrom` and `checkOutBefore`
 * as `HH:MM`. A missing or mistyped field is `400`; a time that is not one is `422`.
 */
export function parseHouseRules(body: unknown): HouseRules {
  const fields = requireObject(body);
  const pets = requireBoolean(fields, 'pets');
  const smoking = requireBoolean(fields, 'smoking');
  const events = requireBoolean(fields, 'events');
  const checkInFrom = requireString(fields, 'checkInFrom');
  const checkOutBefore = requireString(fields, 'checkOutBefore');
  if (!TIME_OF_DAY.test(checkInFrom)) {
    throw new HttpError(422, 'checkInFrom must be a time as HH:MM, from 00:00 to 23:59');
  }
  if (!TIME_OF_DAY.test(checkOutBefore)) {
    throw new HttpError(422, 'checkOutBefore must be a time as HH:MM, from 00:00 to 23:59');
  }
  return { pets, smoking, events, checkInFrom, checkOutBefore };
}

/** The house rules kept as JSON, read back in their fixed order, so every answer has the same shape. */
export function houseRulesOf(json: string): HouseRules {
  const rules = JSON.parse(json) as HouseRules;
  return {
    pets: rules.pets,
    smoking: rules.smoking,
    events: rules.events,
    checkInFrom: rules.checkInFrom,
    checkOutBefore: rules.checkOutBefore,
  };
}
