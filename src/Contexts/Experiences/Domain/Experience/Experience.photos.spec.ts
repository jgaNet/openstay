import { Id } from '@Architecture/Domain';

import { ExperienceSnapshot } from './DTOs';
import { Experience } from './Experience';
import { MAX_EXPERIENCE_PHOTOS } from './ExperiencePhoto';
import { ExperiencePhotoFile } from './ExperiencePhotoFile';
import { ExperienceActor, Permission } from './Organiser';

/**
 * The photos of an experience (the experience-catalog storm: as a listing's): added by its organiser side only, twenty at most, the
 * first the cover; put in a new order that names each photo once; removed by id, the object's key on the fact; each refusal named.
 */
const NOW = new Date('2026-12-17T10:00:00.000Z');
const LATER = new Date('2026-12-17T11:00:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const typeOf = (error: unknown) => (error as { type?: string }).type;
const recorded = (experience: Experience) => experience.pullDomainEvents().map(event => event.constructor.name);
const account = (id: string, permission: Permission | null = null): ExperienceActor => ({ id: new Id(id), permission });
const file = ExperiencePhotoFile.create('a.jpg', JPEG).data!;
const alice = account('alice');

function drafted(organisationId: string | null = null): Experience {
  const experience = Experience.draft({
    by: account('alice', organisationId ? 'owner' : null),
    organisationId,
    at: NOW,
  }).data!;
  experience.pullDomainEvents();
  return experience;
}

const add = (experience: Experience, n: number, by = alice, origin?: { source: string; sha256: string }) =>
  experience.addPhoto(by, file, { key: `experiences/x/${n}`, url: `https://photos.example/${n}` }, NOW, origin);

describe('Experience photos (the experience-catalog storm)', () => {
  it('takes a photo from its organiser, the last of its photos, and records ExperiencePhotoAdded', () => {
    const experience = drafted();
    const first = add(experience, 1);
    expect(first.data).toEqual({
      id: expect.any(String),
      key: 'experiences/x/1',
      url: 'https://photos.example/1',
      type: 'image/jpeg',
      size: 5,
      addedAt: NOW.toISOString(),
    });
    const second = add(experience, 2, alice, { source: 'chatgpt:f-2', sha256: 'abc' });
    expect(second.data).toMatchObject({ source: 'chatgpt:f-2', sha256: 'abc' });
    expect(experience.photos.map(photo => photo.id)).toEqual([first.data!.id, second.data!.id]);
    expect(recorded(experience)).toEqual(['ExperiencePhotoAddedEvent', 'ExperiencePhotoAddedEvent']);
  });

  it('refuses a stranger and a viewer (NotAnExperienceOrganiser); an owner or a manager of its organisation adds', () => {
    const experience = drafted('org-1');
    expect(typeOf(add(experience, 1, account('bob')).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf(add(experience, 1, account('vic', 'viewer')).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf(experience.photoRoomFor(account('vic', 'viewer')).error)).toBe('NotAnExperienceOrganiser');
    expect(add(experience, 1, account('max', 'manager')).isSuccess()).toBe(true);
    expect(experience.photoRoomFor(account('max', 'manager')).data).toBe(MAX_EXPERIENCE_PHOTOS - 1);
  });

  it('takes twenty photos at most (TooManyPhotos)', () => {
    const experience = drafted();
    for (let n = 1; n <= 20; n++) expect(add(experience, n).isSuccess()).toBe(true);
    expect(experience.photoRoomFor(alice).data).toBe(0);
    expect(typeOf(add(experience, 21).error)).toBe('TooManyPhotos');
    expect(experience.photos).toHaveLength(20);
  });

  it('puts the photos in a new order, the first the cover, only when it names each photo once and no other (InvalidPhotoOrder)', () => {
    const experience = drafted();
    const [a, b, c] = [1, 2, 3].map(n => add(experience, n).data!.id);
    experience.pullDomainEvents();

    expect(experience.reorderPhotos(alice, [c, a, b], LATER).isSuccess()).toBe(true);
    expect(experience.photos.map(photo => photo.id)).toEqual([c, a, b]);
    expect(recorded(experience)).toEqual(['ExperiencePhotosReorderedEvent']);

    for (const order of [[a, b], [a, b, c, 'other'], [a, a, b], 'c,a,b', [a, b, 3]]) {
      expect(typeOf(experience.reorderPhotos(alice, order, LATER).error)).toBe('InvalidPhotoOrder');
    }
    expect(typeOf(experience.reorderPhotos(account('bob'), [a, b, c], LATER).error)).toBe('NotAnExperienceOrganiser');
    expect(experience.photos.map(photo => photo.id)).toEqual([c, a, b]);
    expect(recorded(experience)).toEqual([]);
  });

  it('removes a photo, the key of its object on the fact; a photo it does not have is PhotoNotFound', () => {
    const experience = drafted();
    const a = add(experience, 1).data!;
    const b = add(experience, 2).data!;
    experience.pullDomainEvents();

    expect(typeOf(experience.removePhoto(account('bob'), a.id, LATER).error)).toBe('NotAnExperienceOrganiser');
    expect(experience.removePhoto(alice, a.id, LATER).isSuccess()).toBe(true);
    const [removed] = experience.pullDomainEvents();
    expect(removed.constructor.name).toBe('ExperiencePhotoRemovedEvent');
    expect((removed as unknown as { payload: unknown }).payload).toEqual({
      experienceId: experience._id.value,
      photoId: a.id,
      key: 'experiences/x/1',
      by: 'alice',
      at: LATER.toISOString(),
    });
    expect(experience.photos.map(photo => photo.id)).toEqual([b.id]);
    expect(typeOf(experience.removePhoto(alice, a.id, LATER).error)).toBe('PhotoNotFound');
  });

  it('knows a file already imported, by its source or by its bytes, and forgets one removed', () => {
    const experience = drafted();
    const photo = add(experience, 1, alice, { source: 'chatgpt:f-1', sha256: 'hash-1' }).data!;
    expect(experience.photoAlreadyImported({ source: 'chatgpt:f-1' })?.id).toBe(photo.id);
    expect(experience.photoAlreadyImported({ sha256: 'hash-1' })?.id).toBe(photo.id);
    expect(experience.photoAlreadyImported({ source: 'chatgpt:f-2', sha256: 'hash-2' })).toBeNull();
    experience.removePhoto(alice, photo.id, NOW);
    expect(experience.photoAlreadyImported({ source: 'chatgpt:f-1' })).toBeNull();
  });

  it('is rebuilt with its photos in order, recording nothing, and throws on photos that are corrupted', () => {
    const experience = drafted();
    add(experience, 1);
    add(experience, 2);
    const snapshot = experience.toSnapshot();
    const rebuilt = Experience.fromSnapshot(snapshot);
    expect(rebuilt.photos).toEqual(experience.photos);
    expect(recorded(rebuilt)).toEqual([]);

    const corrupted = (photos: unknown) => () =>
      Experience.fromSnapshot({ ...snapshot, photos } as unknown as ExperienceSnapshot);
    expect(corrupted([{ ...snapshot.photos[0], type: 'application/pdf' }])).toThrow(/photos/);
    expect(corrupted([snapshot.photos[0], snapshot.photos[0]])).toThrow(/photos/);
    expect(corrupted(undefined)).toThrow(/photos/);
  });
});
