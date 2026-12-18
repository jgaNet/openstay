/**
 * Application: registers modules and starts them against one event bus.
 *
 * The concrete class adds the transport. See Bootstrap/Fastify/createApplication.ts, which
 * sets the bus, registers the modules and routes, starts the modules, seeds, and only then
 * listens.
 */

import { CommandEvent } from '@Architecture/Domain';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { EventBus } from '@Architecture/Application/EventBus';
import { Module } from '@Architecture/Application/Module';

export abstract class Application {
  #modules = new Map<string, Module>();
  #eventBus?: EventBus;

  /** Begin serving: start the HTTP server, message consumers, etc. */
  abstract start(): Promise<void>;

  getEventBus(): EventBus {
    if (!this.#eventBus) {
      throw new Error('You have to call setEventBus before starting the application');
    }
    return this.#eventBus;
  }

  setEventBus(eventBus: EventBus) {
    this.#eventBus = eventBus;
    return this;
  }

  registerModule(module: Module) {
    if (!this.#eventBus) {
      throw new Error('You have to call setEventBus before registering modules');
    }
    if (this.#modules.has(module.name)) {
      throw new Error(`Module ${module.name} is registered twice`);
    }
    // One bus routes by name: a command or a domain event another context already lists would reach that context's
    // handlers too (ARCH-ONE-HANDLER, ADR 181). The application refuses to start rather than answer with the wrong one.
    for (const other of this.#modules.values()) {
      for (const [kind, ours, theirs] of [
        ['command', module.commands, other.commands],
        ['domain event', module.domainEvents, other.domainEvents],
      ] as const) {
        const taken = new Set(theirs.map(({ event }) => event.name));
        const clash = ours.find(({ event }) => taken.has(event.name));
        if (clash) {
          throw new Error(
            `The ${kind} ${clash.event.name} of module ${module.name} has the name of one module ${other.name} lists: ` +
              `one bus routes by name, so each context names its own (ADR 181)`,
          );
        }
      }
    }
    this.#modules.set(module.name, module);
    return this;
  }

  /** Subscribes every module's handlers to the bus. Awaited, so nothing is served before they listen. */
  async startModules(): Promise<void> {
    await Promise.all([...this.#modules.values()].map(module => module.start(this.#eventBus)));
  }

  /**
   * The handler that decides a command, from whichever registered module lists it: what the
   * transport reads to know who may reach the command (`CommandHandler.anonymous`, ADR 53).
   */
  commandHandlerOf(command: CommandEvent<unknown>): CommandHandler<CommandEvent<unknown>> | undefined {
    for (const module of this.#modules.values()) {
      const handler = module.commandHandlerOf(command.name);
      if (handler) return handler;
    }
    return undefined;
  }

  getModule(name: string): Module {
    const module = this.#modules.get(name);
    if (!module) {
      throw new Error(`Module ${name} not found`);
    }
    return module;
  }
}
