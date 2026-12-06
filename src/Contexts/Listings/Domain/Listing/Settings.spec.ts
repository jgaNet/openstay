import { SETTING_FAMILIES, SETTINGS } from '@SharedKernel/Domain/ListingSettings';

import { SettingCatalogue } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';

import { Settings } from './Settings';

const shared = new SettingCatalogue(new Set(SETTINGS), new Map());

describe('Settings', () => {
  it('are none until the host declares them', () => {
    expect(Settings.unset().names).toEqual([]);
  });

  it('take names from the closed list, in the order given', () => {
    expect(Settings.create(['sea-view', 'seaside', 'cabin'], shared).data?.names).toEqual([
      'sea-view',
      'seaside',
      'cabin',
    ]);
    expect(Settings.create([], shared).isSuccess()).toBe(true);
  });

  it('refuse a name outside the list (UnknownSetting), a name given twice (RepeatedSetting) and a value that is not a list (InvalidSettings)', () => {
    expect(Settings.create(['seaside', 'moon'], shared).error?.type).toBe('UnknownSetting');
    expect(Settings.create(['seaside', 'seaside'], shared).error?.type).toBe('RepeatedSetting');
    expect(Settings.create('seaside', shared).error?.type).toBe('InvalidSettings');
  });

  it('take a setting an administrator accepted, as the catalogue gives it (ADR 124)', () => {
    const withLakeHouse = new SettingCatalogue(new Set([...SETTINGS, 'lake-house']), new Map());
    expect(Settings.create(['lake-house', 'seaside'], withLakeHouse).data?.names).toEqual(['lake-house', 'seaside']);
    expect(Settings.create(['lake-house'], shared).error?.type).toBe('UnknownSetting');
  });

  it('are restored from storage as stored, a name the list no longer holds included', () => {
    expect(Settings.restore(['lake-house']).data?.names).toEqual(['lake-house']);
    expect(Settings.restore(['city', 'city']).error?.type).toBe('RepeatedSetting');
  });

  it('are a list of four families with no name in two of them', () => {
    expect(Object.keys(SETTING_FAMILIES)).toEqual(['surroundings', 'view', 'nearby', 'place']);
    expect(new Set(SETTINGS).size).toBe(SETTINGS.length);
    expect(SETTINGS).toEqual(expect.arrayContaining(['countryside', 'city', 'seaside', 'mountains']));
  });
});
