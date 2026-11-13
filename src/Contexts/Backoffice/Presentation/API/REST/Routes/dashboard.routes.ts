import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyDashboardController } from '@Contexts/Backoffice/Presentation/API/REST/Controllers/FastifyDashboardController';
import { GetDashboardResSchema } from '@Contexts/Backoffice/Presentation/API/REST/Routes/dashboard.routes.schema';

/** Mounted at the root, with the full path: the administrators' operations dashboard (feature 99). */
export const dashboardRoutes = function (
  fastify: FastifyInstance,
  { backofficeModule }: { backofficeModule: Module },
  done: () => void,
) {
  const dashboard = new FastifyDashboardController({ module: backofficeModule });

  fastify.get(
    '/admin/dashboard',
    { schema: { tags: ['backoffice'], response: GetDashboardResSchema } },
    dashboard.read.bind(dashboard),
  );

  done();
};
