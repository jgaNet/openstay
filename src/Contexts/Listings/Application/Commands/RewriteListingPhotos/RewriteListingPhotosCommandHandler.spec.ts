import { jest } from '@jest/globals';
import sharp from 'sharp';

import { ExecutionContext, Logger } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { migrateAsAnEarlierVersion, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { PhotoStoreUnavailable } from '@Contexts/Listings/Application/PhotoExceptions';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { PostgresListingPhotoFiles } from '@Contexts/Listings/Infrastructure/PostgresListingPhotoFiles';
import { PostgresListingPhotoRewrites } from '@Contexts/Listings/Infrastructure/PostgresListingPhotoRewrites';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';
import { SharpPhotoNormaliser } from '@Contexts/Listings/Infrastructure/SharpPhotoNormaliser';

import { RewriteListingPhotosCommandEvent } from './RewriteListingPhotosCommandEvent';
import { RewriteListingPhotosCommandHandler } from './RewriteListingPhotosCommandHandler';

/**
 * The backfill of ADR 160, on a real database, the local stand-in of the store and the real normaliser: photos kept before ADR 157,
 * as they were sent — a phone's JPEG with its GPS position, a PNG, bytes that say JPEG and do not decode, a photo whose object is
 * gone — are each written again once, a few per run, and a refused one is logged, kept as it was and shown to its host only.
 */
const at = new Date('2027-01-10T09:00:00.000Z');
const host = { id: new Id('host-1'), managesOrganisation: false };
const gps = (exif: Buffer) => exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88]));

let database: PostgresDatabase;
let listings: PostgresListings;
let files: PostgresListingPhotoFiles;
let rewrites: PostgresListingPhotoRewrites;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  listings = new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z'));
  files = new PostgresListingPhotoFiles(database, () => 'https://akoste.test');
  rewrites = new PostgresListingPhotoRewrites(database);
  await migrateAsAnEarlierVersion(database);
});

afterEach(async () => {
  await database.close();
});

async function phoneJpeg(): Promise<Uint8Array> {
  const buffer = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .withExifMerge({
      IFD0: { Make: 'Phone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '46/1 9/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '1/1 9/1 0/1' },
    })
    .toBuffer();
  return new Uint8Array(buffer);
}

async function png(): Promise<Uint8Array> {
  const buffer = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .png()
    .withExifMerge({ IFD0: { Make: 'Phone' } })
    .toBuffer();
  return new Uint8Array(buffer);
}

/** A JPEG's first bytes, then nothing an image decoder can read. */
const CORRUPT = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 1, 2, 3, 4, 5, 6, 7, 8]);

/** A listing whose photos were kept as they were sent, as before ADR 157: the bytes go to the store unchanged. */
async function listingKeptBefore(photos: { name: string; bytes: Uint8Array; inStore?: boolean }[]): Promise<Listing> {
  const listing = Listing.create({
    hostId: host.id,
    description: ListingDescription.create({
      title: 'A flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  for (const [i, { name, bytes, inStore = true }] of photos.entries()) {
    const file = ListingPhotoFile.create(name, bytes).data as ListingPhotoFile;
    const key = `listings/${listing._id.value}/photo-${i}`;
    const url = inStore
      ? ((await files.put(key, { type: file.type, bytes })).data as { url: string }).url
      : `https://akoste.test/photos/${key}`;
    expect(listing.addPhoto(host, file, { key, url }, at).isSuccess()).toBe(true);
  }
  await listings.save(listing);
  return listing;
}

/** The database as the deploy finds it: the backfill's table is made on the next start, and takes every photo kept until then. */
async function deploy(): Promise<void> {
  await database.exec('DROP TABLE listings.listing_photo_rewrites');
  await migrateAsAnEarlierVersion(database);
}

function sweep(perRun = 10) {
  const real = new SharpPhotoNormaliser();
  const given: Uint8Array[] = [];
  const normaliser: IPhotoNormaliser = {
    normalise: async file => (given.push(file.bytes), real.normalise(file)),
  };
  return { handler: new RewriteListingPhotosCommandHandler(rewrites, files, normaliser, () => at, perRun), given };
}

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as unknown as Logger;
const context = () => ({ logger }) as unknown as ExecutionContext;
const run = async (handler: RewriteListingPhotosCommandHandler) =>
  (await handler.execute(RewriteListingPhotosCommandEvent.set({}), context())).data;
const outcomes = () =>
  database.all<{ key: string; outcome: string | null; done_at: string | null }>(
    'SELECT key, outcome, done_at FROM listing_photo_rewrites ORDER BY key',
  );
const stored = async (key: string) => (await files.get(key))!;

describe('RewriteListingPhotosCommandHandler (ADR 160)', () => {
  it('writes again, without their EXIF and GPS position, the photos kept before ADR 157, a few per run, each once', async () => {
    const jpeg = await phoneJpeg();
    expect(gps((await sharp(Buffer.from(jpeg)).metadata()).exif!)).toBe(true);
    const listing = await listingKeptBefore([
      { name: 'terrace.jpg', bytes: jpeg },
      { name: 'plan.png', bytes: await png() },
      { name: 'removed.jpg', bytes: jpeg, inStore: false },
    ]);
    await deploy();
    const [terrace, plan, removed] = listing.photos.map(photo => photo.key);
    expect((await outcomes()).map(each => each.outcome)).toEqual([null, null, null]);

    const { handler, given } = sweep(2);
    expect(await run(handler)).toEqual({ rewritten: 2, refused: 0, gone: 0 });
    // The JPEG is the same picture, with no metadata at all; the listing answers it at the size of the bytes kept now.
    const rewritten = await sharp(Buffer.from((await stored(terrace)).bytes)).metadata();
    expect([rewritten.format, rewritten.width, rewritten.height, rewritten.exif]).toEqual(['jpeg', 40, 30, undefined]);
    expect((await stored(plan)).type).toBe('image/png');
    expect((await sharp(Buffer.from((await stored(plan)).bytes)).metadata()).exif).toBeUndefined();
    const sizes = (await listings.findById(listing._id.value))!.photos.map(photo => photo.size);
    expect(sizes.slice(0, 2)).toEqual([(await stored(terrace)).bytes.length, (await stored(plan)).bytes.length]);

    // The next run takes up where the last stopped: the photo whose object is gone is recorded as such.
    expect(await run(handler)).toEqual({ rewritten: 0, refused: 0, gone: 1 });
    expect(await outcomes()).toEqual(
      [
        { key: terrace, outcome: 'rewritten', done_at: at.toISOString() },
        { key: plan, outcome: 'rewritten', done_at: at.toISOString() },
        { key: removed, outcome: 'gone', done_at: at.toISOString() },
      ].sort((a, b) => a.key.localeCompare(b.key)),
    );

    // Done once: the runs that follow find nothing owed, and decode nothing.
    const decoded = given.length;
    expect(await run(handler)).toEqual({ rewritten: 0, refused: 0, gone: 0 });
    expect(given).toHaveLength(decoded);
    // A later start does not make the list again.
    await migrateAsAnEarlierVersion(database);
    expect((await outcomes()).every(each => each.outcome !== null)).toBe(true);
  });

  it('owes nothing for a photo kept after the deploy, nor on a database made after it', async () => {
    await listingKeptBefore([{ name: 'new.jpg', bytes: await phoneJpeg() }]);
    expect(await outcomes()).toEqual([]);
    const { handler, given } = sweep();
    expect(await run(handler)).toEqual({ rewritten: 0, refused: 0, gone: 0 });
    expect(given).toEqual([]);
  });

  it('logs a photo that does not decode, records it so it is never tried again, keeps its bytes, and shows it to its host only', async () => {
    const listing = await listingKeptBefore([
      { name: 'broken.jpg', bytes: CORRUPT },
      { name: 'fine.jpg', bytes: await phoneJpeg() },
    ]);
    await deploy();
    const [broken] = listing.photos.map(photo => photo.key);

    const { handler, given } = sweep();
    expect(await run(handler)).toEqual({ rewritten: 1, refused: 1, gone: 0 });
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('could not be written again'), {
      key: broken,
      reason: 'InvalidPhotoContent',
    });
    expect((await stored(broken)).bytes).toEqual(CORRUPT);
    expect((await outcomes()).find(each => each.key === broken)?.outcome).toBe('refused');

    const decoded = given.length;
    expect(await run(handler)).toEqual({ rewritten: 0, refused: 0, gone: 0 });
    expect(given).toHaveLength(decoded);

    const queries = new PostgresListingQueries(database);
    const shown = async (reader: 'anyone' | 'host') =>
      (await queries.findView(listing._id.value, null, reader))!.photos.map(photo => photo.id);
    expect(await shown('anyone')).toEqual([listing.photos[1].id]);
    expect(await shown('host')).toEqual(listing.photos.map(photo => photo.id));
  });

  it('stops a run when the store does not answer, and tries the photo again on the next', async () => {
    await listingKeptBefore([{ name: 'terrace.jpg', bytes: await phoneJpeg() }]);
    await deploy();
    const read = files.read.bind(files);
    const spy = jest
      .spyOn(files, 'read')
      .mockImplementationOnce(async () => Result.fail(new PhotoStoreUnavailable('the bucket answered 503')));
    const { handler } = sweep();
    expect(await run(handler)).toEqual({ rewritten: 0, refused: 0, gone: 0 });
    expect((await outcomes()).map(each => each.outcome)).toEqual([null]);
    spy.mockImplementation(read);
    expect(await run(handler)).toEqual({ rewritten: 1, refused: 0, gone: 0 });
  });
});
