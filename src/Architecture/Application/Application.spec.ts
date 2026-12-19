import { EventEmitter } from 'node:events';
import { CommandEvent, DomainEvent, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Application } from './Application';
import { CommandHandler } from './CommandHandler';
import { EventHandler } from './EventHandler';
import { Module } from './Module';

class TestApplication extends Application {
  async start() {}
}

/** Two contexts that each name a command RemoveMember and a fact MemberRemoved, as Trips and Accounts once did. */
const accounts = {
  RemoveMember: class RemoveMember extends CommandEvent<{ organisationId: string }> {},
  MemberRemoved: class MemberRemoved extends DomainEvent<{ organisationId: string }> {},
};
const trips = {
  RemoveMember: class RemoveMember extends CommandEvent<{ tripId: string }> {},
  MemberRemoved: class MemberRemoved extends DomainEvent<{ tripId: string }> {},
  RemoveTripMember: class RemoveTripMember extends CommandEvent<{ tripId: string }> {},
  TripMemberRemoved: class TripMemberRemoved extends DomainEvent<{ tripId: string }> {},
};
class Decides extends CommandHandler<CommandEvent<unknown>> {
  async execute(): Promise<IResult> {
    return Result.ok();
  }
}
class Reacts extends EventHandler<DomainEvent<unknown>> {
  async execute(): Promise<IResult> {
    return Result.ok();
  }
}

const application = () =>
  new TestApplication()
    .setEventBus(new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }))
    .registerModule(
      new Module({
        name: 'Accounts',
        commands: [{ event: accounts.RemoveMember, handlers: [new Decides()] }],
        domainEvents: [{ event: accounts.MemberRemoved, handlers: [new Reacts()] }],
      }),
    );

describe('Application', () => {
  it('refuses a context whose command has the name of another context’s: the bus would hand it to both (ADR 181)', () => {
    const clashing = new Module({
      name: 'Trips',
      commands: [{ event: trips.RemoveMember, handlers: [new Decides()] }],
    });

    expect(() => application().registerModule(clashing)).toThrow(
      'The command RemoveMember of module Trips has the name of one module Accounts lists',
    );
  });

  it('refuses a context whose domain event has the name of another context’s', () => {
    const clashing = new Module({
      name: 'Trips',
      domainEvents: [{ event: trips.MemberRemoved, handlers: [new Reacts()] }],
    });

    expect(() => application().registerModule(clashing)).toThrow(
      'The domain event MemberRemoved of module Trips has the name of one module Accounts lists',
    );
  });

  it('refuses the same module twice', () => {
    expect(() => application().registerModule(new Module({ name: 'Accounts' }))).toThrow(
      'Module Accounts is registered twice',
    );
  });

  it('registers contexts that each name their own, and finds each command’s one handler', () => {
    const decides = new Decides();
    const own = new Module({
      name: 'Trips',
      commands: [{ event: trips.RemoveTripMember, handlers: [decides] }],
      domainEvents: [{ event: trips.TripMemberRemoved, handlers: [new Reacts()] }],
    });

    const app = application().registerModule(own);

    expect(app.getModule('Trips')).toBe(own);
    expect(app.commandHandlerOf(trips.RemoveTripMember.set({ tripId: 't' }))).toBe(decides);
  });
});
