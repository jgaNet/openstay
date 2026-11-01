import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** A house rule time is `HH:MM`, from `00:00` to `23:59`. */
export class HouseRuleTimeInvalid extends Exception {
  constructor({ field, time }: { field: string; time: string }) {
    super({
      service: SERVICE,
      type: 'HouseRuleTimeInvalid',
      message: 'A house rule time is HH:MM, from 00:00 to 23:59',
      context: { field, time },
    });
  }
}
