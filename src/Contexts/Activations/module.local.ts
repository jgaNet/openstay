import { Module } from '@Architecture/Application';

/**
 * Activations, declared before its code (ADR 219): the features a client paid for that may be reserved, and whether each is
 * open to everyone or reserved to some organisations and accounts until a date. Its commands, queries and reactions come
 * with the storm `feature-reservations`; until then the module answers nothing and is wired nowhere.
 */
export function activationsWiring() {
  const module = new Module({ name: 'Activations' });
  return { module };
}
