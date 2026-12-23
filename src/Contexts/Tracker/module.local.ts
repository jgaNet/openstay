import { EventEmitter } from 'events';

import { Clock, Module } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { GetOperationQueryHandler, GetOperationsQueryHandler } from '@Contexts/Tracker/Application/Queries';
import { IAdministrators } from '@Contexts/Tracker/Application/Ports/IAdministrators';
import { PostgresOperationRecords } from '@Contexts/Tracker/Infrastructure/PostgresOperationRecords';
import { TrackedEventBus } from '@Contexts/Tracker/Infrastructure/TrackedEventBus';

/**
 * The Tracker, wired to the database the application keeps its state in. The bus is the
 * application's: the in-process bus, decorated so that every operation is recorded. `administrators` says who may follow and list
 * every operation: the composition root gives the adapter over Accounts' read model (ADR 155).
 */
export function trackerWiring(database: PostgresDatabase, clock: Clock, administrators: IAdministrators) {
  const operationRecords = new PostgresOperationRecords(database);

  const eventBus = new TrackedEventBus(
    new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock }),
    operationRecords,
  );

  const module = new Module({
    name: 'Tracker',
    queries: [
      new GetOperationsQueryHandler(operationRecords, administrators),
      new GetOperationQueryHandler(operationRecords, administrators),
    ],
  });

  return { module, eventBus, operationRecords };
}
