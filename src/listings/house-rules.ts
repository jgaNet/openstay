import { Refusal } from '../errors';

/**
 * What a host says a stay allows and when it starts and ends. Times are `HH:MM`, from `00:00` to `23:59`. Until a host
 * declares them, a listing allows none of pets, smoking and events, arrival is from `15:00` and departure before `11:00`.
 */
export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

export const DEFAULT_HOUSE_RULES: HouseRules = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Checks the house rules a host declares: each time is `HH:MM` from `00:00` to `23:59`. Returns them as they are. */
export function checkHouseRules(input: HouseRules): HouseRules {
  if (!TIME.test(input.checkInFrom)) {
    throw new Refusal(422, 'the arrival time is HH:MM, from 00:00 to 23:59');
  }
  if (!TIME.test(input.checkOutBefore)) {
    throw new Refusal(422, 'the departure time is HH:MM, from 00:00 to 23:59');
  }
  return {
    pets: input.pets,
    smoking: input.smoking,
    events: input.events,
    checkInFrom: input.checkInFrom,
    checkOutBefore: input.checkOutBefore,
  };
}
