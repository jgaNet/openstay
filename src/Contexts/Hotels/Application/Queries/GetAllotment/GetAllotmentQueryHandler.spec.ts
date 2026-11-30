import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { AllotmentView } from '@Contexts/Hotels/Domain/Allotment/ReadModels';

import { GetAllotmentQueryHandler } from './GetAllotmentQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const VIEW: AllotmentView = {
  id: 'allot-1',
  roomTypeId: 'type-1',
  establishmentId: 'est-1',
  accountId: 'traveller-1',
  unitIds: ['u1'],
  from: '2027-03-01',
  to: '2027-03-02',
  guests: 1,
  allottedAt: '2026-11-30T10:00:00.000Z',
};

describe('GetAllotmentQueryHandler (the hotels storm)', () => {
  it('answers the allotment to the account that asked for it, and to no one else', async () => {
    const handler = new GetAllotmentQueryHandler({ findView: async id => (id === 'allot-1' ? VIEW : null) });
    expect((await handler.handle({ allotmentId: 'allot-1' }, context('traveller-1'))).data).toEqual(VIEW);
    expect((await handler.handle({ allotmentId: 'allot-1' }, context('other'))).error?.type).toBe('NotFound');
    expect((await handler.handle({ allotmentId: 'nope' }, context('traveller-1'))).error?.type).toBe('NotFound');
    expect((await handler.handle({ allotmentId: 'allot-1' }, context())).error?.type).toBe('NotAllowed');
  });
});
