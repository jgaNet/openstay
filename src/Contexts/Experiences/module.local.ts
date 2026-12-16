import { Module } from '@Architecture/Application';

/**
 * Experiences, declared before its code (ADR 154, ADR 155): what can be done somewhere, published by its organiser and found
 * near a place and on dates. Its commands, queries and reactions come with the storm `experience-catalog`; until then the
 * module answers nothing and is wired nowhere.
 */
export function experiencesWiring() {
  const module = new Module({ name: 'Experiences' });
  return { module };
}
