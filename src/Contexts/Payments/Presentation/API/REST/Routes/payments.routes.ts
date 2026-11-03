import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPaymentsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentsController';
import {
  BookingRefundsResSchema,
  OperationAcceptedSchema,
  PayoutAccountResSchema,
  PayoutScheduleResSchema,
  PayoutsResSchema,
  SetPayoutScheduleBodySchema,
  ReceiptsResSchema,
  ReconciliationQuerySchema,
  ReconciliationResSchema,
  TouristTaxQuerySchema,
  TouristTaxResSchema,
  RefundBodySchema,
  StatementQuerySchema,
  StatementResSchema,
  EarningsQuerySchema,
  EarningsResSchema,
  WebhookBodySchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes.schema';
import { isSignedByProvider } from '@Contexts/Payments/Presentation/API/REST/signature';

/** A host's payout account and schedule under /v1/hosts/me/payout-account and /payout-schedule: opening and choosing are commands, reading queries. */
export const payoutAccountRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.post(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: OperationAcceptedSchema } },
    controller.openPayoutAccount.bind(controller),
  );
  fastify.get(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: PayoutAccountResSchema } },
    controller.payoutAccount.bind(controller),
  );
  fastify.put(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], body: SetPayoutScheduleBodySchema, response: OperationAcceptedSchema } },
    controller.setPayoutSchedule.bind(controller),
  );
  fastify.get(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], response: PayoutScheduleResSchema } },
    controller.payoutSchedule.bind(controller),
  );

  done();
};

/** A host's payouts under /v1/hosts/me/payouts: a query, for the signed-in host, the most recent first (ADR 37). */
export const payoutRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/payouts',
    { schema: { tags: ['payments'], response: PayoutsResSchema } },
    controller.myPayouts.bind(controller),
  );

  done();
};

/** A traveller's receipts under /v1/receipts/mine: a query, for the signed-in traveller, the most recent first (feature 46). */
export const receiptRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/receipts/mine',
    { schema: { tags: ['payments'], response: ReceiptsResSchema } },
    controller.myReceipts.bind(controller),
  );

  done();
};

/** A host's statement under /v1/hosts/me/statement: a query, for the signed-in host, over a range of days (feature 35). */
export const statementRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/statement',
    { schema: { tags: ['payments'], querystring: StatementQuerySchema, response: StatementResSchema } },
    controller.statement.bind(controller),
  );

  done();
};

/** A host's earnings by month under /v1/hosts/me/earnings: a query, for the signed-in host, over one year (feature 48). */
export const earningsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/earnings',
    { schema: { tags: ['payments'], querystring: EarningsQuerySchema, response: EarningsResSchema } },
    controller.earnings.bind(controller),
  );

  done();
};

/** A host's tourist tax collected under /v1/hosts/me/tourist-tax: a query, for the signed-in host, over one month (feature 38). */
export const touristTaxRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/tourist-tax',
    { schema: { tags: ['payments'], querystring: TouristTaxQuerySchema, response: TouristTaxResSchema } },
    controller.touristTax.bind(controller),
  );

  done();
};

/** The administrators' reconciliation under /v1/admin/reconciliation: a query, over one day, for an administrator (ADR 41). */
export const reconciliationRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.get(
    '/admin/reconciliation',
    { schema: { tags: ['payments'], querystring: ReconciliationQuerySchema, response: ReconciliationResSchema } },
    controller.reconcile.bind(controller),
  );

  done();
};

const BookingParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/**
 * A booking's payment under /v1/bookings/:id/pay: paying is a command, accepted at once; the provider's payment and its payUrl are
 * the operation's answer (ADR 32). A booking's refunds under /v1/bookings/:id/refunds: a host's refund is a command, and reading them a query
 * (ADR 36).
 */
export const bookingPaymentRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.post(
    '/bookings/:id/pay',
    { schema: { tags: ['payments'], params: BookingParamsSchema, response: OperationAcceptedSchema } },
    controller.payBooking.bind(controller),
  );
  fastify.post(
    '/bookings/:id/declare-paid',
    { schema: { tags: ['payments'], params: BookingParamsSchema, response: OperationAcceptedSchema } },
    controller.declarePaidDirectly.bind(controller),
  );
  fastify.post(
    '/bookings/:id/refunds',
    {
      schema: {
        tags: ['payments'],
        params: BookingParamsSchema,
        body: RefundBodySchema,
        response: OperationAcceptedSchema,
      },
    },
    controller.refundBooking.bind(controller),
  );
  fastify.get(
    '/bookings/:id/refunds',
    { schema: { tags: ['payments'], params: BookingParamsSchema, response: BookingRefundsResSchema } },
    controller.bookingRefunds.bind(controller),
  );

  done();
};

/**
 * The provider's webhooks at /v1/payments/webhook. Anyone may call it: the signature decides, and a call whose signature
 * does not match the secret, or has none, or is more than five minutes old, is refused 400 and changes nothing. The body
 * is read as sent, because the signature is over those bytes.
 */
export const webhookRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule, webhookSecret }: { paymentsModule: Module; webhookSecret?: string },
  done: () => void,
) {
  const controller = new FastifyPaymentsController({ module: paymentsModule });

  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, raw, parsed) => {
    const body = raw as string;
    if (
      !isSignedByProvider({
        header: req.headers['provider-signature'] as string | undefined,
        body,
        secret: webhookSecret,
      })
    ) {
      return parsed(Object.assign(new Error('The signature does not match'), { statusCode: 400 }));
    }
    try {
      parsed(null, JSON.parse(body));
    } catch {
      parsed(Object.assign(new Error('The body is not JSON'), { statusCode: 400 }));
    }
  });

  fastify.post(
    '/payments/webhook',
    { schema: { tags: ['payments'], body: WebhookBodySchema, response: OperationAcceptedSchema } },
    controller.webhook.bind(controller),
  );

  done();
};
