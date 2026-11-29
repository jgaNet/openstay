import { Id } from '@Architecture/Domain';

import { Listing, ListingSnapshot } from './Listing';
import { ListingDescription } from './ListingDescription';
import { VerificationDocumentKind } from './VerificationDocumentKind';
import { VerificationNote } from './VerificationNote';
import { VerificationRefusalReason } from './VerificationRefusalReason';

const description = () =>
  ListingDescription.create({
    title: 'A flat by the harbour',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const asManager = { id: new Id('manager-1'), managesOrganisation: true };
const asStranger = { id: new Id('stranger-1'), managesOrganisation: false };
const admin = new Id('admin-1');
const note = VerificationNote.create('Checked the deeds against the passport').data as VerificationNote;
const reason = VerificationRefusalReason.create('The address on the bill is not the listing')
  .data as VerificationRefusalReason;
const identity = VerificationDocumentKind.create('identity').data as VerificationDocumentKind;
const home = VerificationDocumentKind.create('home').data as VerificationDocumentKind;
const at = new Date('2026-05-01T09:00:00.000Z');
const later = new Date('2026-05-02T09:00:00.000Z');

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function draft(): Listing {
  const listing = Listing.create({ hostId: host, description: description() });
  listing.pullDomainEvents();
  return listing;
}

/** A listing with both documents sent and its verification asked for, its events pulled. */
function pending(): Listing {
  const listing = draft();
  listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
  listing.sendVerificationDocument(asHost, home, { name: 'bill.png', bytes: PNG }, at);
  listing.requestVerification(asHost, at);
  listing.pullDomainEvents();
  return listing;
}

describe('Verification documents (feature 106)', () => {
  it('are sent by the host, kept with their kind, name, type read from the bytes, size and time, and recorded', () => {
    const listing = draft();

    const sent = listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
    expect(sent.isSuccess()).toBe(true);
    expect(sent.data).toEqual({
      document: {
        id: expect.any(String),
        kind: 'identity',
        name: 'passport.pdf',
        type: 'application/pdf',
        size: PDF.length,
        sentAt: '2026-05-01T09:00:00.000Z',
      },
      replacedDocumentId: null,
    });
    expect(listing.verificationDocuments).toEqual([sent.data?.document]);
    const [recorded] = listing.pullDomainEvents();
    expect(recorded.name).toBe('VerificationDocumentSentEvent');
    expect(recorded.payload).toEqual({
      listingId: expect.any(String),
      documentId: sent.data?.document.id,
      kind: 'identity',
      replacedDocumentId: null,
    });
  });

  it('are sent by a manager of its organisation, and by nobody else', () => {
    const listing = draft();
    listing.moveToOrganisation(host, new Id('org-1'));

    expect(listing.sendVerificationDocument(asManager, identity, { name: 'id.pdf', bytes: PDF }, at).isSuccess()).toBe(
      true,
    );
    const refused = listing.sendVerificationDocument(asStranger, home, { name: 'bill.pdf', bytes: PDF }, at);
    expect(refused.isFailure()).toBe(true);
    expect(refused.error?.type).toBe('NotYourListing');
  });

  it('replace the document of the same kind while no request is made, naming the one replaced', () => {
    const listing = draft();
    const first = listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
    listing.pullDomainEvents();

    const second = listing.sendVerificationDocument(asHost, identity, { name: 'card.png', bytes: PNG }, later);
    expect(second.isSuccess()).toBe(true);
    expect(second.data?.replacedDocumentId).toBe(first.data?.document.id);
    expect(listing.verificationDocuments).toEqual([expect.objectContaining({ kind: 'identity', name: 'card.png' })]);
    expect(listing.pullDomainEvents()[0].payload).toMatchObject({ replacedDocumentId: first.data?.document.id });
  });

  it('are refused as a file: an empty one, one of another type, an unnamed one', () => {
    const listing = draft();
    const empty = listing.sendVerificationDocument(asHost, identity, { name: 'x.pdf', bytes: new Uint8Array(0) }, at);
    expect(empty.error?.type).toBe('InvalidVerificationDocumentSize');
    const text = listing.sendVerificationDocument(
      asHost,
      identity,
      { name: 'x.pdf', bytes: new TextEncoder().encode('hello') },
      at,
    );
    expect(text.error?.type).toBe('UnsupportedVerificationDocumentType');
    const unnamed = listing.sendVerificationDocument(asHost, identity, { name: '', bytes: PDF }, at);
    expect(unnamed.error?.type).toBe('InvalidVerificationDocumentName');
    expect(listing.verificationDocuments).toEqual([]);
    expect(listing.pullDomainEvents()).toEqual([]);
  });

  it('are refused while a request is pending, on a verified listing and on an archived one', () => {
    const listing = pending();
    expect(listing.sendVerificationDocument(asHost, identity, { name: 'x.pdf', bytes: PDF }, later).error?.type).toBe(
      'VerificationRequestPending',
    );

    const verified = draft();
    verified.verify(note, admin, at);
    expect(verified.sendVerificationDocument(asHost, identity, { name: 'x.pdf', bytes: PDF }, at).error?.type).toBe(
      'ListingAlreadyVerified',
    );

    const archived = draft();
    archived.archive(asHost);
    expect(archived.sendVerificationDocument(asHost, identity, { name: 'x.pdf', bytes: PDF }, at).error?.type).toBe(
      'ListingIsArchived',
    );
  });
});

describe('A verification request (feature 106)', () => {
  it('is made once both kinds are sent, and recorded with its time', () => {
    const listing = draft();
    listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
    listing.sendVerificationDocument(asHost, home, { name: 'bill.png', bytes: PNG }, at);
    listing.pullDomainEvents();

    expect(listing.requestVerification(asHost, later).isSuccess()).toBe(true);
    expect(listing.verificationRequestedAt).toEqual(later);
    const [recorded] = listing.pullDomainEvents();
    expect(recorded.name).toBe('ListingVerificationRequestedEvent');
    expect(recorded.payload).toEqual({ listingId: expect.any(String), at: '2026-05-02T09:00:00.000Z' });
  });

  it('is refused with the kind missing, and leaves the documents sent', () => {
    const listing = draft();
    expect(listing.requestVerification(asHost, at).error?.type).toBe('VerificationDocumentMissing');
    expect(listing.requestVerification(asHost, at).error?.context).toEqual({ kind: 'identity' });

    listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
    const missingHome = listing.requestVerification(asHost, at);
    expect(missingHome.error?.type).toBe('VerificationDocumentMissing');
    expect(missingHome.error?.context).toEqual({ kind: 'home' });
    expect(listing.verificationDocuments).toHaveLength(1);
    expect(listing.verificationRequestedAt).toBeNull();
  });

  it('is refused while one is pending, on a verified listing, on an archived one, and to a stranger', () => {
    const listing = pending();
    expect(listing.requestVerification(asHost, later).error?.type).toBe('VerificationRequestPending');
    expect(listing.requestVerification(asStranger, later).error?.type).toBe('NotYourListing');

    const verified = draft();
    verified.verify(note, admin, at);
    expect(verified.requestVerification(asHost, at).error?.type).toBe('ListingAlreadyVerified');

    const archived = draft();
    archived.archive(asHost);
    expect(archived.requestVerification(asHost, at).error?.type).toBe('ListingIsArchived');
  });

  it('is refused by an administrator with a reason, which discards the documents and records both facts', () => {
    const listing = pending();
    const [identityId, homeId] = listing.verificationDocuments.map(each => each.id);

    const refused = listing.refuseVerification(reason, admin, later);
    expect(refused.isSuccess()).toBe(true);
    expect(refused.data).toEqual({ discardedDocumentIds: [identityId, homeId] });
    expect(listing.verificationRequestedAt).toBeNull();
    expect(listing.verificationDocuments).toEqual([]);
    expect(listing.verificationRefusal).toEqual({ reason: reason.value, at: later });
    expect(listing.verifiedAt).toBeNull();

    const recorded = listing.pullDomainEvents();
    expect(recorded.map(event => event.name)).toEqual([
      'ListingVerificationRefusedEvent',
      'VerificationDocumentsDiscardedEvent',
    ]);
    expect(recorded[0].payload).toEqual({
      listingId: expect.any(String),
      reason: reason.value,
      adminId: 'admin-1',
      at: '2026-05-02T09:00:00.000Z',
    });
    expect(recorded[1].payload).toEqual({ listingId: expect.any(String), documentIds: [identityId, homeId] });
  });

  it('cannot be refused where none is pending', () => {
    const listing = draft();
    expect(listing.refuseVerification(reason, admin, at).error?.type).toBe('VerificationRequestNotPending');
    expect(listing.pullDomainEvents()).toEqual([]);

    const refusedOnce = pending();
    refusedOnce.refuseVerification(reason, admin, later);
    expect(refusedOnce.refuseVerification(reason, admin, later).error?.type).toBe('VerificationRequestNotPending');
  });

  it('is asked again after a refusal, with new documents, and the refusal is left behind', () => {
    const listing = pending();
    listing.refuseVerification(reason, admin, later);
    listing.pullDomainEvents();

    expect(listing.requestVerification(asHost, later).error?.type).toBe('VerificationDocumentMissing');
    listing.sendVerificationDocument(asHost, identity, { name: 'card.png', bytes: PNG }, later);
    listing.sendVerificationDocument(asHost, home, { name: 'lease.pdf', bytes: PDF }, later);
    expect(listing.requestVerification(asHost, later).isSuccess()).toBe(true);
    expect(listing.verificationRefusal).toBeNull();
    expect(listing.verificationRequestedAt).toEqual(later);
  });

  it('is closed by the verification, which discards the documents beside the verified fact', () => {
    const listing = pending();
    const documentIds = listing.verificationDocuments.map(each => each.id);

    const verified = listing.verify(note, admin, later);
    expect(verified.isSuccess()).toBe(true);
    expect(verified.data).toEqual({ discardedDocumentIds: documentIds });
    expect(listing.verifiedAt).toEqual(later);
    expect(listing.verificationRequestedAt).toBeNull();
    expect(listing.verificationDocuments).toEqual([]);
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual([
      'ListingVerifiedEvent',
      'VerificationDocumentsDiscardedEvent',
    ]);
  });

  it('is not what a verification with no request discards: that one records only the verified fact', () => {
    const listing = draft();
    listing.sendVerificationDocument(asHost, identity, { name: 'passport.pdf', bytes: PDF }, at);
    listing.pullDomainEvents();

    const verified = listing.verify(note, admin, later);
    expect(verified.data).toEqual({ discardedDocumentIds: [] });
    expect(listing.pullDomainEvents().map(event => event.name)).toEqual(['ListingVerifiedEvent']);
    // The document sent before the request stays the host's, and a verified listing takes no request.
    expect(listing.verificationDocuments).toHaveLength(1);
  });

  it('is rebuilt from storage as it was, and rebuilding records nothing', () => {
    const listing = pending();
    const snapshot: ListingSnapshot = listing.toSnapshot();
    expect(snapshot.verificationRequestedAt).toBe('2026-05-01T09:00:00.000Z');
    expect(snapshot.verificationDocuments).toHaveLength(2);

    const rebuilt = Listing.fromSnapshot(snapshot);
    expect(rebuilt.verificationRequestedAt).toEqual(at);
    expect(rebuilt.verificationDocuments).toEqual(listing.verificationDocuments);
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    listing.refuseVerification(reason, admin, later);
    const refused = Listing.fromSnapshot(listing.toSnapshot());
    expect(refused.verificationRefusal).toEqual({ reason: reason.value, at: later });
    expect(refused.verificationDocuments).toEqual([]);
  });

  it('throws on a stored document of an unknown kind or type: corrupted storage is no refusal', () => {
    const snapshot = pending().toSnapshot();
    const [first, second] = snapshot.verificationDocuments;
    expect(() =>
      Listing.fromSnapshot({ ...snapshot, verificationDocuments: [{ ...first, kind: 'passport' }, second] }),
    ).toThrow();
    expect(() =>
      Listing.fromSnapshot({ ...snapshot, verificationDocuments: [first, { ...second, type: 'text/plain' }] }),
    ).toThrow();
  });
});
