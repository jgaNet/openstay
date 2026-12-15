import { expect, jest } from '@jest/globals';

import { NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { EventBus, ExecutionContext, OperationStatus } from '@Architecture/Application';
import { InMemoryDataSource } from '@Architecture/Infrastructure/DataSources/InMemoryDataSource';
import { Role } from '@SharedKernel/Domain';

import { GetOperationQueryHandler } from '@Contexts/Tracker/Application/Queries/GetOperation/GetOperationQueryHandler';
import { GetOperationsQueryHandler } from '@Contexts/Tracker/Application/Queries/GetOperations/GetOperationsQueryHandler';
import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';
import { InMemoryOperationRecords } from '@Contexts/Tracker/Infrastructure/InMemoryOperationRecords';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as EventBus;
const as = (role: Role, subjectId = '') =>
  new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId, role } });
const anonymous = as(Role.GUEST);

const record = (id: string, subjectId?: string): OperationRecord => ({
  id,
  name: 'DoSomething',
  status: OperationStatus.SUCCESS,
  traceId: 'trace',
  subjectId,
  createdAt: new Date('2026-01-01T10:00:00Z'),
});

const records = new InMemoryOperationRecords(new InMemoryDataSource<OperationRecord>());
// Accounts says who is an administrator (ADR 155): here, the account `root` alone. A role in the context decides nothing.
const administrators = { isAdministrator: async (id: string) => id === 'root' };
const handler = new GetOperationQueryHandler(records, administrators);
const listing = new GetOperationsQueryHandler(records, administrators);
beforeAll(async () => {
  await records.save(record('nobody', ''));
  await records.save(record('alice', 'alice'));
});

describe('GetOperation', () => {
  it('shows an operation nobody started to whoever holds its id, signed in or not', async () => {
    for (const context of [anonymous, as(Role.USER, 'bob')]) {
      expect((await handler.execute({ id: 'nobody' }, context)).data).toMatchObject({ id: 'nobody' });
    }
  });

  it('shows an operation an account started to that account and to an administrator', async () => {
    for (const context of [as(Role.USER, 'alice'), as(Role.USER, 'root')]) {
      expect((await handler.execute({ id: 'alice' }, context)).data).toMatchObject({ id: 'alice' });
    }
  });

  it('asks an anonymous caller to sign in for anything else, known or not', async () => {
    for (const id of ['alice', 'unknown']) {
      expect((await handler.execute({ id }, anonymous)).error).toBeInstanceOf(NotAllowedException);
    }
  });

  it('tells another account that an operation it did not start does not exist', async () => {
    for (const id of ['alice', 'unknown']) {
      expect((await handler.execute({ id }, as(Role.USER, 'bob'))).error).toBeInstanceOf(NotFoundException);
    }
  });

  it('asks Accounts who is an administrator, and believes no role the context carries', async () => {
    expect((await handler.execute({ id: 'alice' }, as(Role.ADMIN, 'mallory'))).error).toBeInstanceOf(NotFoundException);
  });
});

describe('GetOperations', () => {
  it('lists every operation to an administrator Accounts names, and to nobody else', async () => {
    expect((await listing.handle({}, as(Role.USER, 'root'))).data).toHaveLength(2);
    for (const context of [as(Role.USER, 'alice'), as(Role.ADMIN, 'mallory'), anonymous]) {
      expect((await listing.handle({}, context)).error).toBeInstanceOf(NotAllowedException);
    }
  });
});
