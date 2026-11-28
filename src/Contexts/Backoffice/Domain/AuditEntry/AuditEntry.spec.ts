import { AuditEntry } from './AuditEntry';
import { AuditEntryRecordedEvent } from './AuditEntryEvents';

const decided = {
  adminId: 'admin-1',
  action: 'account-suspended',
  subjectId: 'account-9',
  note: 'Spam',
  at: '2026-05-01T10:00:00.000Z',
};

describe('AuditEntry', () => {
  it('is written with the decision: its id is born here and it records that it was written', () => {
    const written = AuditEntry.create(decided);

    expect(written.isSuccess()).toBe(true);
    if (written.isFailure()) return;
    expect(written.data.toSnapshot()).toMatchObject({
      adminId: 'admin-1',
      action: 'account-suspended',
      subjectId: 'account-9',
      note: 'Spam',
    });
    expect(written.data.toSnapshot().id).toEqual(expect.any(String));
    const events = written.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(AuditEntryRecordedEvent);
  });

  it('keeps a decision that takes no note as null, and the time as the decision gave it', () => {
    const written = AuditEntry.create({ ...decided, note: null, at: '2026-05-01T10:00:00Z' });

    expect(written.isSuccess()).toBe(true);
    if (written.isFailure()) return;
    expect(written.data.toSnapshot()).toMatchObject({ note: null, at: '2026-05-01T10:00:00.000Z' });
  });

  it('refuses an entry that names no administrator, action or subject, or a time that is not one', () => {
    expect(AuditEntry.create({ ...decided, adminId: '' }).isFailure()).toBe(true);
    expect(AuditEntry.create({ ...decided, action: '' }).isFailure()).toBe(true);
    expect(AuditEntry.create({ ...decided, subjectId: '' }).isFailure()).toBe(true);
    expect(AuditEntry.create({ ...decided, at: 'not a time' }).isFailure()).toBe(true);
  });

  it('is rebuilt from storage with its id, recording nothing', () => {
    const snapshot = { id: 'entry-1', ...decided, note: null };

    const rebuilt = AuditEntry.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
  });
});
