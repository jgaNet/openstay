import type { FastifyInstance } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isDayOfWeek } from '../listings/arrival-days';
import { isRecord } from '../listings/listing-description';
import { type PayoutSchedule, PayoutScheduleStore } from './payout-schedule';

/**
 * Reads the schedule a host sends: `{ schedule, weekday }`, `schedule` `daily` or `weekly`, and `weekday` a day of the week
 * for `weekly` only, which `daily` must leave out. Answers the schedule, or why the body is not one.
 */
function readSchedule(body: unknown): PayoutSchedule | string {
  if (!isRecord(body)) {
    return 'the body must be an object with a schedule';
  }
  const { schedule, weekday } = body;
  if (schedule === 'daily') {
    if (weekday !== undefined && weekday !== null) {
      return "weekday is for a weekly schedule only: leave it out for 'daily'";
    }
    return { schedule: 'daily', weekday: null };
  }
  if (schedule !== 'weekly') {
    return "schedule must be 'daily' or 'weekly'";
  }
  if (typeof weekday !== 'string' || !isDayOfWeek(weekday)) {
    return 'weekday must be a day of the week, monday to sunday, for a weekly schedule';
  }
  return { schedule: 'weekly', weekday };
}

/**
 * Registers the host's payout schedule routes on `api`, which is already under the API prefix. A host sets their own schedule,
 * and reads it: `daily` until they set one. Changing it changes when what is due is paid, not what is owed.
 */
export function registerPayoutScheduleRoutes(
  api: FastifyInstance,
  schedules: PayoutScheduleStore,
  accounts: AccountStore,
): void {
  api.get('/hosts/me/payout-schedule', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return reply.code(403).send({ error: 'only a host can do this' });
    }
    return reply.code(200).send(await schedules.find(account.id));
  });

  api.put('/hosts/me/payout-schedule', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return reply.code(403).send({ error: 'only a host can do this' });
    }
    const schedule = readSchedule(request.body);
    if (typeof schedule === 'string') {
      return reply.code(400).send({ error: schedule });
    }
    await schedules.set(account.id, schedule, new Date().toISOString());
    return reply.code(200).send(schedule);
  });
}
