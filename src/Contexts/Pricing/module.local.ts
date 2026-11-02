import { Module } from '@Architecture/Application';

/**
 * The Pricing context, declared by the J4 session before its first feature (conventions/domain.yaml, ADR 27).
 * It has no command, query or reaction yet: the features that need it bring them.
 */
export const localPricingModule = new Module({ name: 'Pricing' });
