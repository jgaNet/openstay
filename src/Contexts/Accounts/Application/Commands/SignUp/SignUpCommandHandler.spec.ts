import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';
import { InvalidEmailFormat } from '@SharedKernel/Domain';

import { SignUpCommandEvent, SignUpCommandHandler, SignUpPayload } from '@Contexts/Accounts/Application/Commands';
import { EmailAlreadyUsed, PasswordTooShort } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/SqliteAccountRepository';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';

describe('SignUpCommandHandler', () => {
  let database: SqliteDataSource;
  let accounts: SqliteAccountRepository;
  let handler: SignUpCommandHandler;
  let pendingFacts: () => number;

  const signUp = async (payload: SignUpPayload) => {
    const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter() });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: {},
      eventBus,
      unitOfWork: new SqliteUnitOfWork(database),
    });
    // The bus hands the handler an Operation; the in-memory bus builds one for us.
    return handler.handle(eventBus.publish(SignUpCommandEvent.set(payload), context));
  };

  beforeEach(() => {
    database = SqliteDataSource.open(':memory:');
    accounts = new SqliteAccountRepository(database);
    handler = new SignUpCommandHandler(accounts, new ScryptPasswordHasher());
    pendingFacts = () => (database.database.prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n;
  });
  afterEach(() => database.close());

  it('creates the account, answers its id, and never stores the password', async () => {
    const operation = await signUp({ email: 'ada@example.com', password: 'correct horse', roles: ['host'] });

    expect(operation.result?.isSuccess()).toBe(true);
    const account = await accounts.findById(operation.result?.data as string);
    expect(account?.email.value).toBe('ada@example.com');
    expect(account?.passwordHash).not.toContain('correct horse');
    expect(account?.version).toBe(1);
  });

  it('refuses an email already used, whatever its case, and stores nothing', async () => {
    await signUp({ email: 'ada@example.com', password: 'correct horse', roles: ['host'] });
    const second = await signUp({ email: 'ADA@example.com', password: 'another one', roles: ['traveller'] });

    expect(second.result?.error).toBeInstanceOf(EmailAlreadyUsed);
    expect(pendingFacts()).toBe(0);
  });

  it.each([
    [{ email: 'ada', password: 'correct horse', roles: ['host'] }, InvalidEmailFormat],
    [{ email: 'ada@example.com', password: 'short', roles: ['host'] }, PasswordTooShort],
  ])('refuses %j', async (payload, exception) => {
    expect((await signUp(payload)).result?.error).toBeInstanceOf(exception);
  });
});
