import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a city's night cap to be set: `nights`, the most nights a listing there may be let in a calendar year (1 to 365), or `null` to
 * lift it. Only an administrator sets it; setting it again replaces it (feature 93, ADR 92).
 */
export class SetCityNightCapCommandEvent extends CommandEvent<{ city: string; nights: number | null }> {}
