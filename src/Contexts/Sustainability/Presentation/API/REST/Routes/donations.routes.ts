import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyDonationsController } from '@Contexts/Sustainability/Presentation/API/REST/Controllers/FastifyDonationsController';
import {
  DonateBodySchema,
  DonationParamsSchema,
  GetDonationResSchema,
  GetDonorsQuerySchema,
  ListDonationsResSchema,
  ListDonorsResSchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/donations.routes.schema';

/** Mounted at the root, under the API's prefix: giving a donation, reading it, reading the donor's own (request 80) and reading a month's donors (request 81). */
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

  fastify.get(
    '/donors',
    { schema: { tags: ['donations'], querystring: GetDonorsQuerySchema, response: ListDonorsResSchema } },
    donations.listDonors.bind(donations),
  );

  done();
};
