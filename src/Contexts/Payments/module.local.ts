import { Module } from '@Architecture/Application';

/**
 * The Payments context, declared by the J4 session before its first feature (conventions/domain.yaml, ADR 30).
 * It has no command, query or reaction yet: the features that need it bring them.
 */
export const localPaymentsModule = new Module({ name: 'Payments' });
