import { Module } from '@Architecture/Application';

/**
 * Distribution (ADR 149): the connection between an establishment and the channel manager it already uses. Declared before its
 * first feature, so that its relationships can be decided in the context map; it has no command, query or reaction yet. The
 * hotel-distribution storm (conventions/storms/hotel-distribution.yaml) says what it will hold.
 */
export function distributionWiring() {
  const module = new Module({ name: 'Distribution' });
  return { module };
}
