import { Module } from '@Architecture/Application';

/**
 * The Journeys context (ADR 193): a person's goal on Akoste, kept until it is reached or given up, which guides and books nothing.
 * Declared before its code: the storm book-accommodation-journey says what it brings, and the module lists its commands, queries
 * and handlers as they are written. It is not given to the application yet, and its tools stay behind the JOURNEYS switch (ADR 194).
 */
export function journeysWiring() {
  const module = new Module({ name: 'Journeys' });

  return { module };
}
