import { Id } from '@Architecture/Domain';

import { TravellerPassport } from './TravellerPassport';

const account = new Id('traveller-1');
const at = new Date('2026-12-10T10:00:00.000Z');

const described = {
  firstName: '  Camille ',
  lastName: 'Durand',
  presentation: 'Infirmière, j’aime les villes à pied.',
  languages: ['français', 'anglais', 'Français'],
  city: 'Lyon',
};

const typeOf = (result: { isFailure(): boolean; error?: { type: string } }) =>
  result.isFailure() ? (result as { error: { type: string } }).error.type : null;

describe('TravellerPassport', () => {
  it('is opened empty, with every element hidden, and records that it was', () => {
    const passport = TravellerPassport.openFor(account);

    expect(passport.pullDomainEvents().map(event => event.name)).toEqual(['PassportOpenedEvent']);
    expect(passport.toSnapshot()).toMatchObject({
      accountId: 'traveller-1',
      firstName: '',
      photo: null,
      shown: [],
      preferences: null,
    });
  });

  it('keeps a description trimmed, its languages once each in the order given', () => {
    const passport = TravellerPassport.openFor(account);
    passport.pullDomainEvents();

    expect(passport.describe(described).isSuccess()).toBe(true);
    expect(passport.toSnapshot()).toMatchObject({
      firstName: 'Camille',
      lastName: 'Durand',
      languages: ['français', 'anglais'],
      city: 'Lyon',
    });
    expect(passport.pullDomainEvents().map(event => event.name)).toEqual(['PassportDescribedEvent']);
  });

  it.each([
    [{ firstName: ' ' }, 'InvalidPassportName'],
    [{ firstName: 'x'.repeat(41) }, 'InvalidPassportName'],
    [{ lastName: 'x'.repeat(41) }, 'InvalidPassportName'],
    [{ presentation: 'x'.repeat(501) }, 'PassportPresentationTooLong'],
    [{ languages: Array.from({ length: 11 }, (_, i) => `langue ${i}`) }, 'InvalidPassportLanguages'],
    [{ languages: [''] }, 'InvalidPassportLanguages'],
    [{ city: 'x'.repeat(81) }, 'InvalidPassportCity'],
  ])('refuses a description with %j, by name', (change, type) => {
    const passport = TravellerPassport.openFor(account);
    passport.pullDomainEvents();

    expect(typeOf(passport.describe({ ...described, ...change }))).toBe(type);
    expect(passport.pullDomainEvents()).toEqual([]);
    expect(passport.toSnapshot().firstName).toBe('');
  });

  it('shows the elements chosen and keeps the others as they were, recording only a change', () => {
    const passport = TravellerPassport.openFor(account);
    passport.pullDomainEvents();

    expect(passport.setVisibility({ photo: true, stamps: true }).isSuccess()).toBe(true);
    expect(passport.setVisibility({ stamps: false, city: false }).isSuccess()).toBe(true);
    expect(passport.toSnapshot().shown).toEqual(['photo']);

    const again = passport.setVisibility({ photo: true });
    expect(again.isSuccess() && again.data).toBe(false);
    expect(passport.pullDomainEvents().map(event => event.name)).toEqual([
      'PassportVisibilitySetEvent',
      'PassportVisibilitySetEvent',
    ]);
  });

  it('refuses an element the passport does not have', () => {
    const passport = TravellerPassport.openFor(account);

    expect(typeOf(passport.setVisibility({ email: true }))).toBe('UnknownPassportElement');
  });

  it('replaces a photo, answers the one it replaced, and a removal of none is refused', () => {
    const passport = TravellerPassport.openFor(account);

    expect(passport.setPhoto('photo-1', at)).toBeNull();
    expect(passport.setPhoto('photo-2', at)).toBe('photo-1');
    const removed = passport.removePhoto();
    expect(removed.isSuccess() && removed.data).toBe('photo-2');
    expect(typeOf(passport.removePhoto())).toBe('NoPassportPhoto');
  });

  it('takes one report of a photo per account, never by its own traveller, with a reason', () => {
    const passport = TravellerPassport.openFor(account);
    passport.setPhoto('photo-1', at);
    passport.pullDomainEvents();

    expect(typeOf(passport.reportPhoto({ reporterId: 'traveller-1', reason: 'x', at }))).toBe('OwnPassportPhoto');
    expect(typeOf(passport.reportPhoto({ reporterId: 'host-1', reason: ' ', at }))).toBe('InvalidReportReason');
    const reported = passport.reportPhoto({ reporterId: 'host-1', reason: 'Not a person', at });
    expect(reported.isSuccess()).toBe(true);
    expect(typeOf(passport.reportPhoto({ reporterId: 'host-1', reason: 'Again', at }))).toBe('AlreadyReported');

    const events = passport.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PassportPhotoReportedEvent']);
    expect(events[0].payload).toMatchObject({
      accountId: 'traveller-1',
      photoId: 'photo-1',
      reporterId: 'host-1',
      reason: 'Not a person',
      reportedAt: at.toISOString(),
    });
  });

  it('lets a new photo be reported again by an account that reported the one before', () => {
    const passport = TravellerPassport.openFor(account);
    passport.setPhoto('photo-1', at);
    passport.reportPhoto({ reporterId: 'host-1', reason: 'Not a person', at });
    passport.setPhoto('photo-2', at);

    expect(passport.reportPhoto({ reporterId: 'host-1', reason: 'Still not', at }).isSuccess()).toBe(true);
  });

  it('removes the photo an upheld report was about once, and leaves a newer one', () => {
    const passport = TravellerPassport.openFor(account);
    passport.setPhoto('photo-1', at);
    passport.pullDomainEvents();

    expect(passport.removeUpheldPhoto('photo-1')).toBe(true);
    expect(passport.removeUpheldPhoto('photo-1')).toBe(false);
    passport.setPhoto('photo-2', at);
    expect(passport.removeUpheldPhoto('photo-1')).toBe(false);
    expect(passport.photoId).toBe('photo-2');
    const removal = passport.pullDomainEvents()[0];
    expect(removal.payload).toEqual({ accountId: 'traveller-1', photoId: 'photo-1', by: 'moderation' });
  });

  it('keeps preferences whose settings are in the list and whose currency Akoste prices in', () => {
    const passport = TravellerPassport.openFor(account);
    const known = ['wifi', 'kitchen'];

    expect(
      passport
        .setPreferences({ adults: 2, children: 1, pet: true, settings: ['wifi', 'wifi'], currency: 'CHF' }, known)
        .isSuccess(),
    ).toBe(true);
    expect(passport.toSnapshot().preferences).toEqual({
      adults: 2,
      children: 1,
      pet: true,
      settings: ['wifi'],
      currency: 'CHF',
    });
  });

  it.each([
    [{ adults: 0 }, 'InvalidTravelGuests'],
    [{ adults: 1.5 }, 'InvalidTravelGuests'],
    [{ children: 17 }, 'InvalidTravelGuests'],
    [{ settings: ['sauna'] }, 'UnknownPreferredSetting'],
    [{ currency: 'USD' }, 'InvalidCurrency'],
  ])('refuses preferences with %j, by name', (change, type) => {
    const passport = TravellerPassport.openFor(account);
    const preferences = { adults: 2, children: 0, pet: false, settings: [], currency: null, ...change };

    expect(typeOf(passport.setPreferences(preferences, ['wifi']))).toBe(type);
    expect(passport.toSnapshot().preferences).toBeNull();
  });

  it('erases everything with the account, answering the photo whose bytes go', () => {
    const passport = TravellerPassport.openFor(account);
    passport.describe(described);
    passport.setPhoto('photo-1', at);
    passport.setVisibility({ photo: true });

    expect(passport.erase()).toBe('photo-1');
    expect(passport.toSnapshot()).toMatchObject({ firstName: '', photo: null, shown: [], preferences: null });
  });

  it('is rebuilt from storage as it was saved, recording nothing, and throws on an element it does not have', () => {
    const passport = TravellerPassport.openFor(account);
    passport.describe(described);
    passport.setPhoto('photo-1', at);
    const snapshot = passport.toSnapshot();

    const rebuilt = TravellerPassport.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => TravellerPassport.fromSnapshot({ ...snapshot, shown: ['email' as never] })).toThrow();
  });

  describe('an upload link for the photo', () => {
    const secret = 'a'.repeat(40);
    const later = (minutes: number) => new Date(at.getTime() + minutes * 60_000);

    it('takes one photo within thirty minutes, and is closed by it', () => {
      const passport = TravellerPassport.openFor(account);
      passport.setPhoto('photo-1', at);
      passport.pullDomainEvents();

      const opened = passport.openPhotoUploadLink(secret, at);
      expect(opened.isSuccess() && opened.data.expiresAt.toISOString()).toBe(later(30).toISOString());
      expect(passport.pullDomainEvents().map(event => event.name)).toEqual(['PassportPhotoUploadLinkOpenedEvent']);

      const set = passport.setPhotoByLink(secret, 'photo-2', later(29));
      expect(set.isSuccess() && set.data).toBe('photo-1');
      expect(passport.photoId).toBe('photo-2');
      expect(passport.pullDomainEvents().map(event => event.name)).toEqual([
        'PassportPhotoUploadLinkClosedEvent',
        'PassportPhotoSetEvent',
      ]);
      expect(typeOf(passport.setPhotoByLink(secret, 'photo-3', later(29)))).toBe('PassportPhotoUploadLinkClosed');
    });

    it('refuses a photo past its thirty minutes, a secret it does not carry, and one a new link replaced', () => {
      const passport = TravellerPassport.openFor(account);
      passport.openPhotoUploadLink(secret, at);

      expect(typeOf(passport.setPhotoByLink(secret, 'photo-1', later(30)))).toBe('PassportPhotoUploadLinkExpired');
      expect(typeOf(passport.setPhotoByLink('b'.repeat(40), 'photo-1', later(1)))).toBe(
        'PassportPhotoUploadLinkClosed',
      );

      passport.openPhotoUploadLink('c'.repeat(40), later(1));
      expect(typeOf(passport.photoUploadLinkOpen(secret, later(2)))).toBe('PassportPhotoUploadLinkClosed');
      expect(passport.photoUploadLinkOpen('c'.repeat(40), later(2)).isSuccess()).toBe(true);
      expect(passport.photoId).toBeNull();
    });

    it('refuses a secret too short to be unguessable, and is kept through storage and erased with the passport', () => {
      const passport = TravellerPassport.openFor(account);
      expect(typeOf(passport.openPhotoUploadLink('short', at))).toBe('InvalidPassportPhotoUploadLink');

      passport.openPhotoUploadLink(secret, at);
      const rebuilt = TravellerPassport.fromSnapshot(passport.toSnapshot());
      expect(rebuilt.photoUploadLinkOpen(secret, later(1)).isSuccess()).toBe(true);

      rebuilt.erase();
      expect(rebuilt.toSnapshot().photoUploadLink).toBeNull();
    });
  });
});
