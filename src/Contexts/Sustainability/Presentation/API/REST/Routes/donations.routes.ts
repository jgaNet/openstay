import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyDonationsController } from '@Contexts/Sustainability/Presentation/API/REST/Controllers/FastifyDonationsController';
import {
  DonateBodySchema,
  DonationParamsSchema,
  GetDonationResSchema,
  ListDonationsResSchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/donations.routes.schema';

/** Mounted at the root, under the API's prefix: giving a donation, reading it and reading the donor's own (request 80). */
export const donationRoutes = function (
  fastify: FastifyInstance,
  { sustainabilityModule }: { sustainabilityModule: Module },
  done: () => void,
) {
  const donations = new FastifyDonationsController({ module: sustainabilityModule });

  fastify.post(
    '/donations',
    { schema: { tags: ['donations'], body: DonateBodySchema } },
    donations.donate.bind(donations),
  );

  fastify.get(
    '/donations/mine',
    { schema: { tags: ['donations'], response: ListDonationsResSchema } },
    donations.listMyDonations.bind(donations),
  );

  fastify.get(
    '/donations/:id',
    { schema: { tags: ['donations'], params: DonationParamsSchema, response: GetDonationResSchema } },
    donations.getDonation.bind(donations),
  );

  done();
};
