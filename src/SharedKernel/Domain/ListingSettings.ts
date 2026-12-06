/**
 * The settings a place may be described by, as a vocabulary every context agrees on: Listings keeps what a host
 * declares from this list, and Booking refuses a search that names a setting outside it (ADR 122). The list is closed
 * and as exhaustive as it can be, in four families: where the place is, what it looks onto, what is nearby, and what
 * kind of place it is. A read shows them in this order.
 */
export const SETTING_FAMILIES = {
  surroundings: [
    'seaside',
    'beachfront',
    'mountains',
    'ski-resort',
    'countryside',
    'village',
    'city',
    'city-centre',
    'historic-district',
    'forest',
    'lakeside',
    'riverside',
    'island',
    'vineyard',
    'nature-park',
    'desert',
  ],
  view: ['sea-view', 'mountain-view', 'lake-view', 'city-view', 'panoramic-view'],
  nearby: [
    'beach-nearby',
    'ski-slopes-nearby',
    'hiking-nearby',
    'shops-nearby',
    'restaurants-nearby',
    'public-transport-nearby',
    'train-station-nearby',
    'golf-nearby',
    'spa-nearby',
  ],
  place: [
    'unusual',
    'cabin',
    'treehouse',
    'yurt-or-tent',
    'boat',
    'chalet',
    'farm',
    'castle-or-manor',
    'architect-house',
    'historic-home',
    'eco-friendly',
  ],
} as const;

export type SettingFamily = keyof typeof SETTING_FAMILIES;
export type SettingName = (typeof SETTING_FAMILIES)[SettingFamily][number];

/** Every setting, family after family, in the order a read shows them. */
export const SETTINGS: readonly SettingName[] = Object.values(SETTING_FAMILIES).flat() as SettingName[];

/**
 * The settings named, in the order of the list, whatever order they were given in; a name outside it (a setting an administrator
 * accepted, ADR 124) comes after, in the order given.
 */
export function settingsInListOrder(names: readonly string[]): string[] {
  const rank = (name: string) => {
    const at = SETTINGS.indexOf(name as SettingName);
    return at === -1 ? SETTINGS.length : at;
  };
  return [...names].sort((a, b) => rank(a) - rank(b));
}
