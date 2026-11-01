import { Module } from '@Architecture/Application';

/**
 * The Listings context, declared by the strategic session before the first feature (conventions/domain.yaml).
 * It has no command, query or reaction yet: the features that need it bring them.
 */
export const localListingsModule = new Module({ name: 'Listings' });
