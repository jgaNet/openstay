import { Module } from '@Architecture/Application';

/**
 * Trips (ADR 175): a traveller's trip, kept and shared with their group, its stages and its visits. Declared before its first
 * feature, so that its relationships can be decided in the context map; it has no command, query or reaction yet. The trips storm
 * (conventions/storms/trips.yaml) says what it will hold.
 */
export function tripsWiring() {
  const module = new Module({ name: 'Trips' });
  return { module };
}
