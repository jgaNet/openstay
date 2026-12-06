import { SETTING_FAMILIES, SETTINGS } from '@SharedKernel/Domain/ListingSettings';

import { Settings } from './Settings';

describe('Settings', () => {
  it('are none until the host declares them', () => {
    expect(Settings.unset().names).toEqual([]);
  });

  it('take names from the closed list, in the order given', () => {
    expect(Settings.create(['sea-view', 'seaside', 'cabin']).data?.names).toEqual(['sea-view', 'seaside', 'cabin']);
    expect(Settings.create([]).isSuccess()).toBe(true);
  });

  it('refuse a name outside the list (UnknownSetting), a name given twice (RepeatedSetting) and a value that is not a list (InvalidSettings)', () => {
    expect(Settings.create(['seaside', 'moon']).error?.type).toBe('UnknownSetting');
    expect(Settings.create(['seaside', 'seaside']).error?.type).toBe('RepeatedSetting');
    expect(Settings.create('seaside').error?.type).toBe('InvalidSettings');
  });

  it('are a list of four families with no name in two of them', () => {
    expect(Object.keys(SETTING_FAMILIES)).toEqual(['surroundings', 'view', 'nearby', 'place']);
    expect(new Set(SETTINGS).size).toBe(SETTINGS.length);
    expect(SETTINGS).toEqual(expect.arrayContaining(['countryside', 'city', 'seaside', 'mountains']));
  });
});
