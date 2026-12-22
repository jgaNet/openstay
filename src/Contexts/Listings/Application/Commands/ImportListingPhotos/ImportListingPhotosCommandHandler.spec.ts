import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { InvalidPhotoContent } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingPhotoFile, ListingPhotoType } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { IPhotoNormaliser, NormalisedPhoto } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import {
  PhotoStoreUnavailable,
  PhotoUnreachable,
  PhotoUrlNotAllowed,
} from '@Contexts/Listings/Application/PhotoExceptions';

import { ImportListingPhotosCommandEvent, PhotoImportFile } from './ImportListingPhotosCommandEvent';
import { ImportListingPhotosAnswer, ImportListingPhotosCommandHandler } from './ImportListingPhotosCommandHandler';

/**
 * The import of the files an assistant passes (feature import-listing-photos), against fakes: a network of temporary addresses, a
 * normaliser that says what each file decodes to, a store that remembers what it holds. Who acts is decided before a byte is read;
 * each file is answered on its own, in order; a file already imported, by its source or its bytes, adds nothing; a save that loses a
 * race leaves no object behind; no answer and no log carries a temporary address.
 */
const NOW = new Date('2026-12-08T10:00:00.000Z');
const jpeg = (seed: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seed, seed]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const BROKEN = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xde, 0xad]);
const SECRET = 'sig=temporary-secret';

/** The temporary addresses ChatGPT would give: each answers its bytes, or the refusal of the guarded fetch. */
class FakeNetwork implements IPhotoFetcher {
  fetched: string[] = [];
  constructor(private readonly files: Record<string, Uint8Array | 'private' | 'gone'>) {}
  async fetch(url: string): Promise<IResult<{ bytes: Uint8Array; name: string }>> {
    this.fetched.push(url);
    const file = this.files[url];
    if (file === 'private') return Result.fail(new PhotoUrlNotAllowed(url, 'a private host'));
    if (file === undefined || file === 'gone')
      return Result.fail(new PhotoUnreachable(url, 'the address answered 404'));
    return Result.ok({ bytes: file, name: 'download' });
  }
}

/** Every JPEG decodes as itself, 4000 × 3000, except BROKEN. */
class FakeNormaliser implements IPhotoNormaliser {
  async normalise({ type, bytes }: { type: ListingPhotoType; bytes: Uint8Array }): Promise<IResult<NormalisedPhoto>> {
    if (bytes[4] === 0xde) return Result.fail(new InvalidPhotoContent());
    return Result.ok({ bytes, type, width: 4000, height: 3000 });
  }
}

class FakeFiles implements IListingPhotoFiles {
  kept = new Map<string, Uint8Array>();
  removed: string[] = [];
  async put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>> {
    this.kept.set(key, file.bytes);
    return Result.ok({ url: `https://photos.example/${key}` });
  }
  async read(): Promise<IResult<null>> {
    return Result.ok(null);
  }
  async remove(key: string): Promise<IResult<undefined>> {
    this.kept.delete(key);
    this.removed.push(key);
    return Result.ok();
  }
}

function draft(): Listing {
  const listing = Listing.create({
    hostId: new Id('host-1'),
    description: ListingDescription.create({
      title: 'A flat',
      city: 'La Rochelle',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    }).data as ListingDescription,
  });
  listing.pullDomainEvents();
  return listing;
}

function setup(
  listing: Listing,
  files: Record<string, Uint8Array | 'private' | 'gone'>,
  options: { manages?: boolean; conflict?: boolean } = {},
) {
  const network = new FakeNetwork(files);
  const store = new FakeFiles();
  const saved: Listing[] = [];
  const logged: unknown[] = [];
  const handler = new ImportListingPhotosCommandHandler(
    {
      findById: async () => listing,
      save: async (it: Listing) =>
        options.conflict
          ? Result.fail(new ConcurrencyConflictException('Listings', 'The listing was changed meanwhile'))
          : (saved.push(it), Result.ok()),
    } as never,
    { permissionIn: async () => (options.manages ? 'manager' : null) } as never,
    store,
    network,
    new FakeNormaliser(),
    () => NOW,
    'https://akoste.example',
  );
  const context = (id: string) =>
    ({
      auth: { subjectId: id, role: Role.USER },
      traceId: 'trace-1',
      afterCommit: () => undefined,
      eventBus: { publish: () => undefined },
      logger: {
        info: (...line: unknown[]) => logged.push(line),
        warn: (...line: unknown[]) => logged.push(line),
        error: (...line: unknown[]) => logged.push(line),
      },
    }) as unknown as ExecutionContext;
  const run = async (photos: PhotoImportFile[], by = 'host-1') =>
    handler.execute(ImportListingPhotosCommandEvent.set({ listingId: listing._id.value, photos }), context(by));
  /** The command as the bus runs it: in transactions of its own, over a unit of work that says whether one is open. */
  const handled = async (photos: PhotoImportFile[], unitOfWork: InMemoryUnitOfWork) => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const signedIn = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'host-1', role: Role.USER },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(
      bus.publish(ImportListingPhotosCommandEvent.set({ listingId: listing._id.value, photos }), signedIn),
    );
  };
  return { run, handled, network, store, saved, logged };
}

const file = (id: string): PhotoImportFile => ({
  provider: 'openai',
  fileId: id,
  url: `https://files.example/${id}?${SECRET}`,
});
const answerOf = (result: IResult<unknown>) => result.data as ImportListingPhotosAnswer;

describe('ImportListingPhotosCommandHandler (feature import-listing-photos)', () => {
  it('adds every file in the order given, answers each one, and leaves the draft a draft', async () => {
    const listing = draft();
    const { run, store, saved } = setup(listing, {
      [file('a').url]: jpeg(1),
      [file('b').url]: jpeg(2),
      [file('c').url]: jpeg(3),
    });
    const answer = answerOf(await run([file('a'), file('b'), file('c')]));

    expect(answer.results.map(each => [each.fileId, each.status])).toEqual([
      ['a', 'uploaded'],
      ['b', 'uploaded'],
      ['c', 'uploaded'],
    ]);
    expect(answer.summary).toEqual({
      requested: 3,
      uploaded: 3,
      alreadyImported: 0,
      rejected: 0,
      totalPhotos: 3,
      remainingSlots: 17,
    });
    expect(answer.listingStatus).toBe(ListingStatus.DRAFT);
    expect(answer.photos.map(each => each.id)).toEqual(
      answer.results.map(each => (each as { photoId: string }).photoId),
    );
    expect(answer.uploadPage).toBe(`https://akoste.example/host/#${listing._id.value}`);
    expect(store.kept.size).toBe(3);
    expect(saved).toHaveLength(1);
    expect(listing.photos.map(each => each.source)).toEqual(['openai:a', 'openai:b', 'openai:c']);
  });

  it('adds the good files of a mixed import and answers each bad one by the rule’s name and what the host can do', async () => {
    const { run, store } = setup(draft(), {
      [file('ok-1').url]: jpeg(1),
      [file('pdf').url]: PDF,
      [file('broken').url]: BROKEN,
      [file('private').url]: 'private',
      [file('expired').url]: 'gone',
      [file('ok-2').url]: jpeg(2),
    });
    const answer = answerOf(await run(['ok-1', 'pdf', 'broken', 'private', 'expired', 'ok-2'].map(file)));

    expect(
      answer.results.map(each =>
        each.status === 'rejected' ? [each.fileId, each.error.code, each.error.action] : [each.fileId, each.status],
      ),
    ).toEqual([
      ['ok-1', 'uploaded'],
      ['pdf', 'UnsupportedPhotoType', 'choose_another_file'],
      ['broken', 'InvalidPhotoContent', 'choose_another_file'],
      ['private', 'PhotoUrlNotAllowed', 'use_upload_page'],
      ['expired', 'PhotoUnreachable', 'send_again'],
      ['ok-2', 'uploaded'],
    ]);
    expect(answer.summary).toMatchObject({ uploaded: 2, rejected: 4, totalPhotos: 2 });
    expect(store.kept.size).toBe(2);
  });

  it('adds nothing when the same files come again after a timeout, and reads none of them again', async () => {
    const listing = draft();
    const { run, network, store } = setup(listing, { [file('a').url]: jpeg(1), [file('b').url]: jpeg(2) });
    const first = answerOf(await run([file('a'), file('b')]));
    network.fetched = [];

    const again = answerOf(await run([file('a'), file('b')]));
    expect(again.results).toEqual(first.results.map(each => ({ ...each, status: 'alreadyImported' })));
    expect(again.summary).toMatchObject({ uploaded: 0, alreadyImported: 2, totalPhotos: 2 });
    expect(network.fetched).toEqual([]);
    expect(store.kept.size).toBe(2);
  });

  it('answers a file with the bytes of a photo already on the listing alreadyImported, under another id, and keeps nothing', async () => {
    const listing = draft();
    const { run, store } = setup(listing, { [file('a').url]: jpeg(1), [file('copy').url]: jpeg(1) });
    const first = answerOf(await run([file('a')]));
    const copy = answerOf(await run([file('copy')]));

    expect(copy.results).toEqual([
      { fileId: 'copy', status: 'alreadyImported', photoId: first.photos[0].id, url: first.photos[0].url },
    ]);
    expect(store.kept.size).toBe(1);
  });

  it('imports a file again once its photo was removed', async () => {
    const listing = draft();
    const { run } = setup(listing, { [file('a').url]: jpeg(1) });
    const first = answerOf(await run([file('a')]));
    listing.removePhoto({ id: new Id('host-1'), managesOrganisation: false }, first.photos[0].id);

    const again = answerOf(await run([file('a')]));
    expect(again.results[0]).toMatchObject({ status: 'uploaded' });
    expect((again.results[0] as { photoId: string }).photoId).not.toBe(first.photos[0].id);
  });

  it('never goes past twenty photos: the files past the room left are TooManyPhotos, and are not read', async () => {
    const listing = draft();
    const network: Record<string, Uint8Array> = {};
    for (let n = 0; n < 22; n++) network[file(`f${n}`).url] = jpeg(n);
    const { run, network: fetcher } = setup(listing, network);
    await run(Array.from({ length: 18 }, (_, n) => file(`f${n}`)));
    fetcher.fetched = [];

    const answer = answerOf(await run([18, 19, 20, 21].map(n => file(`f${n}`))));
    expect(answer.results.map(each => each.status)).toEqual(['uploaded', 'uploaded', 'rejected', 'rejected']);
    expect(answer.results[2]).toMatchObject({ error: { code: 'TooManyPhotos', action: 'remove_photos' } });
    expect(answer.summary).toMatchObject({ totalPhotos: 20, remainingSlots: 0 });

    fetcher.fetched = [];
    const full = answerOf(await run([file('f21')]));
    expect(full.results[0]).toMatchObject({ status: 'rejected', error: { code: 'TooManyPhotos' } });
    expect(fetcher.fetched).toEqual([]);
  });

  it('refuses anyone but the listing’s side before a file is read or kept, and lets a manager of its organisation import', async () => {
    const listing = draft();
    const stranger = setup(listing, { [file('a').url]: jpeg(1) });
    expect((await stranger.run([file('a')], 'stranger-1')).error).toMatchObject({ type: 'NotYourListing' });
    expect(stranger.network.fetched).toEqual([]);
    expect(stranger.store.kept.size).toBe(0);

    listing.moveToOrganisation(new Id('host-1'), new Id('org-1'));
    const manager = setup(listing, { [file('a').url]: jpeg(1) }, { manages: true });
    expect(answerOf(await manager.run([file('a')], 'manager-1')).summary.uploaded).toBe(1);
  });

  it('refuses an archived listing, and an import of no file or of more than twenty, whole', async () => {
    const listing = draft();
    const { run, network } = setup(listing, {});
    expect((await run([])).error).toMatchObject({ type: 'InvalidPhotoImport' });
    expect((await run(Array.from({ length: 21 }, (_, n) => file(`f${n}`)))).error).toMatchObject({
      type: 'InvalidPhotoImport',
    });
    expect((await run([{ provider: 'openai', fileId: '', url: 'x' }])).error).toMatchObject({
      type: 'InvalidPhotoImport',
    });

    listing.archive({ id: new Id('host-1'), managesOrganisation: false });
    expect((await run([file('a')])).error).toMatchObject({ type: 'ListingIsArchived' });
    expect(network.fetched).toEqual([]);
  });

  it('removes every object an attempt kept when its save loses a race, so that deciding again leaves none behind', async () => {
    const { run, store } = setup(draft(), { [file('a').url]: jpeg(1), [file('b').url]: jpeg(2) }, { conflict: true });
    const result = await run([file('a'), file('b')]);

    expect(result.error).toBeInstanceOf(ConcurrencyConflictException);
    expect(store.kept.size).toBe(0);
    expect(store.removed).toHaveLength(2);
  });

  it('answers a file the store refused PhotoStoreUnavailable, to retry, and still adds the others', async () => {
    const listing = draft();
    const { run, store } = setup(listing, { [file('a').url]: jpeg(1), [file('b').url]: jpeg(2) });
    const put = store.put.bind(store);
    let calls = 0;
    store.put = async (key, photo) =>
      ++calls === 1 ? Result.fail(new PhotoStoreUnavailable('the bucket answered 503')) : put(key, photo);

    const answer = answerOf(await run([file('a'), file('b')]));
    expect(
      answer.results.map(each => (each.status === 'rejected' ? [each.error.code, each.error.action] : each.status)),
    ).toEqual([['PhotoStoreUnavailable', 'retry'], 'uploaded']);
    expect(store.kept.size).toBe(1);
  });

  it('writes the temporary address in no answer and no log line, and measures the import in one structured line', async () => {
    const { run, logged } = setup(draft(), { [file('a').url]: jpeg(1), [file('gone').url]: 'gone' });
    const answer = await run([file('a'), file('gone')]);

    expect(JSON.stringify(answer.data)).not.toContain(SECRET);
    expect(JSON.stringify(logged)).not.toContain(SECRET);
    expect(logged).toContainEqual([
      'ImportListingPhotos',
      expect.objectContaining({
        providers: ['openai'],
        requested: 2,
        uploaded: 1,
        rejected: 1,
        rejectedBy: { PhotoUnreachable: 1 },
        bytesKept: 6,
      }),
    ]);
  });

  it('reads the type from the bytes, never from the name the provider gives', async () => {
    const { run } = setup(draft(), { [file('a').url]: PDF });
    const answer = answerOf(await run([{ ...file('a'), name: 'holiday.jpg' }]));
    expect(answer.results[0]).toMatchObject({ status: 'rejected', error: { code: 'UnsupportedPhotoType' } });
    expect(ListingPhotoFile.create('holiday.jpg', PDF).error?.type).toBe('UnsupportedPhotoType');
  });

  it('reads the files before the command’s transaction opens, once, even when the transaction loses races (ADR 205)', async () => {
    const listing = draft();
    const { handled, network } = setup(listing, { [file('a').url]: jpeg(1) }, { conflict: true });
    const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
    const during: boolean[] = [];
    const fetch = network.fetch.bind(network);
    network.fetch = async url => (during.push(unitOfWork.hasActiveTransaction()), fetch(url));

    const operation = await handled([file('a')], unitOfWork);

    // The fake keeps the listing the first attempt changed, so the second finds the photo there: what is held here is the reads.
    expect(operation.status).toBe('SUCCESS');
    expect(during).toEqual([false]);
    expect(network.fetched).toEqual([file('a').url]);
  });
});
