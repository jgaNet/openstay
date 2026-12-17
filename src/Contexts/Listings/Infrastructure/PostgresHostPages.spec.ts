import { Id } from '@Architecture/Domain';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageName } from '@Contexts/Listings/Domain/HostPage/HostPageName';

import { PostgresHostPageQueries } from './PostgresHostPageQueries';
import { PostgresHostPages } from './PostgresHostPages';
import { PostgresListings } from './PostgresListings';

/**
 * The store of the pages (the direct-channel storm): a name and an owner each held by one page, a write over a newer version a
 * conflict, and the reads answering a page with the listings it may show, its owner's and the ones picked, the newest first.
 */
let database: PostgresDatabase;
let pages: PostgresHostPages;
let queries: PostgresHostPageQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z'));
  pages = new PostgresHostPages(database);
  queries = new PostgresHostPageQueries(database);
  await database.migrate();
});
afterEach(() => database.close());

const opened = (owner: HostPageOwner, name: string) =>
  HostPage.openFor({
    owner,
    name: HostPageName.from(name).data as HostPageName,
    by: { id: new Id(owner.id), managesOrganisation: true },
    nameTaken: false,
    ownerHasPage: false,
  }).data as HostPage;

describe('PostgresHostPages', () => {
  it('stores a page, answers the facts of the collection, and reads it back at its next version', async () => {
    const page = opened({ kind: 'account', id: 'host-1' }, 'casa-azul');
    expect((await pages.save(page)).isSuccess()).toBe(true);

    expect(await pages.isNameTaken('casa-azul')).toBe(true);
    expect(await pages.isNameTaken('maison')).toBe(false);
    expect(await pages.hasPage({ kind: 'account', id: 'host-1' })).toBe(true);
    expect(await pages.hasPage({ kind: 'organisation', id: 'host-1' })).toBe(false);
    expect((await pages.findById(page._id.value))?.toSnapshot()).toMatchObject({ name: 'casa-azul', version: 1 });
  });

  it('refuses a second page under one name or for one owner as a conflict', async () => {
    await pages.save(opened({ kind: 'account', id: 'host-1' }, 'casa-azul'));

    expect((await pages.save(opened({ kind: 'account', id: 'host-2' }, 'casa-azul'))).isFailure()).toBe(true);
    expect((await pages.save(opened({ kind: 'account', id: 'host-1' }, 'maison'))).isFailure()).toBe(true);
  });

  it('refuses a write over a newer version, and a rename to a name another page took', async () => {
    const page = opened({ kind: 'account', id: 'host-1' }, 'casa-azul');
    await pages.save(page);
    await pages.save(opened({ kind: 'account', id: 'host-2' }, 'maison'));
    const first = (await pages.findById(page._id.value))!;
    const second = (await pages.findById(page._id.value))!;
    const by = { id: new Id('host-1'), managesOrganisation: false };

    first.rename(by, HostPageName.from('autre').data as HostPageName, { nameTaken: false });
    expect((await pages.save(first)).isSuccess()).toBe(true);
    second.rename(by, HostPageName.from('encore').data as HostPageName, { nameTaken: false });
    expect((await pages.save(second)).isFailure()).toBe(true);

    const third = (await pages.findById(page._id.value))!;
    third.rename(by, HostPageName.from('maison').data as HostPageName, { nameTaken: false });
    expect((await pages.save(third)).isFailure()).toBe(true);
    expect(await pages.isNameTaken('casa-azul')).toBe(false);
  });
});

describe('PostgresHostPageQueries', () => {
  it('answers a page with what its owner picked, null until then, and nothing for a name no page has', async () => {
    const page = opened({ kind: 'account', id: 'host-1' }, 'casa-azul');
    await pages.save(page);

    expect(await queries.findByName('casa-azul')).toEqual({
      id: page._id.value,
      name: 'casa-azul',
      owner: { kind: 'account', id: 'host-1' },
      picked: null,
      listings: [],
    });
    expect(await queries.findByName('nobody')).toBeNull();
    expect(
      (
        await queries.findByOwners([
          { kind: 'organisation', id: 'org-1' },
          { kind: 'account', id: 'host-1' },
        ])
      ).map(each => each.name),
    ).toEqual(['casa-azul']);
  });
});
