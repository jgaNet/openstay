import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { CommandHandler } from './CommandHandler';
import { Module } from './Module';
import { QueryHandler } from './QueryHandler';

class Greet extends CommandEvent<{ name: string }> {}
class GreetHandler extends CommandHandler<Greet> {
  async execute(): Promise<IResult> {
    return Result.ok();
  }
}
class Wave extends CommandEvent<undefined> {}
/** Anyone may wave: the one command of this module a caller nobody signed in may reach (ADR 53). */
class WaveHandler extends CommandHandler<Wave> {
  static readonly anonymous = true;
  async execute(): Promise<IResult> {
    return Result.ok();
  }
}
class CountGreetings extends QueryHandler<{ count(): number }, void, IResult<number>> {
  async execute(): Promise<IResult<number>> {
    return Result.ok(this.queries.count());
  }
}

describe('Module', () => {
  const greet = new GreetHandler();
  const count = new CountGreetings({ count: () => 3 });
  const module = new Module({
    name: 'Greetings',
    commands: [
      { event: Greet, handlers: [greet] },
      { event: Wave, handlers: [new WaveHandler()] },
    ],
    queries: [count],
  });

  it('finds a command handler by its class', async () => {
    expect(module.getCommand(GreetHandler)).toBe(greet);
  });

  it('finds a query handler by its class', async () => {
    expect(module.getQuery(CountGreetings)).toBe(count);
  });

  it('names what is missing', async () => {
    class Bow extends CommandHandler<Wave> {
      async execute(): Promise<IResult> {
        return Result.ok();
      }
    }
    expect(() => module.getCommand(Bow)).toThrow('Missing command handler Bow in module Greetings');
  });

  it('subscribes every handler to its event name', async () => {
    const subscribed: string[] = [];
    await module.subscribe({
      connect: async () => undefined,
      publish: () => {
        throw new Error('not used');
      },
      subscribe: async (channel: string) => {
        subscribed.push(channel);
      },
    });

    expect(subscribed).toEqual(['Greet', 'Wave']);
  });

  it("finds the one handler of a command by the command's name, and says whether an anonymous caller may reach it", () => {
    expect(module.commandHandlerOf(Greet.set({ name: 'Alice' }).name)).toBe(greet);
    expect(CommandHandler.isAnonymous(greet)).toBe(false);
    const wave = module.commandHandlerOf('Wave');
    expect(wave && CommandHandler.isAnonymous(wave)).toBe(true);
    expect(module.commandHandlerOf('Bow')).toBeUndefined();
  });
});
