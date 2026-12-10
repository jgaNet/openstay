import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyMonthlyDonationsController } from '@Contexts/Sustainability/Presentation/API/REST/Controllers/FastifyMonthlyDonationsController';
import {
  ChangeMonthlyDonationAmountBodySchema,
  GetMonthlyDonationResSchema,
  ListMonthlyDonationsResSchema,
  MonthlyDonationParamsSchema,
  PledgeMonthlyDonationBodySchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/monthly-donations.routes.schema';

/** Mounted at the root, under the API's prefix: pledging a monthly donation, stopping it, changing its amount, and reading it (ADR 139). */
export const monthlyDonationRoutes = function (
  fastify: FastifyInstance,
  { sustainabilityModule }: { sustainabilityModule: Module },
  done: () => void,
) {
  const monthly = new FastifyMonthlyDonationsController({ module: sustainabilityModule });

  fastify.post(
    '/monthly-donations',
    { schema: { tags: ['donations'], body: PledgeMonthlyDonationBodySchema } },
    monthly.pledgeMonthlyDonation.bind(monthly),
  );

  fastify.post(
    '/monthly-donations/:id/stop',
    { schema: { tags: ['donations'], params: MonthlyDonationParamsSchema } },
    monthly.stopMonthlyDonation.bind(monthly),
  );

  fastify.post(
    '/monthly-donations/:id/change-amount',
    {
      schema: { tags: ['donations'], params: MonthlyDonationParamsSchema, body: ChangeMonthlyDonationAmountBodySchema },
    },
    monthly.changeMonthlyDonationAmount.bind(monthly),
  );

  fastify.get(
    '/monthly-donations/mine',
    { schema: { tags: ['donations'], response: ListMonthlyDonationsResSchema } },
    monthly.listMyMonthlyDonations.bind(monthly),
  );

  fastify.get(
    '/monthly-donations/:id',
    { schema: { tags: ['donations'], params: MonthlyDonationParamsSchema, response: GetMonthlyDonationResSchema } },
    monthly.getMonthlyDonation.bind(monthly),
  );

  done();
};
