import { HttpStatus, Inject, Injectable, RawBodyRequest } from '@nestjs/common';
import Stripe from 'stripe';
import { envs } from '../config/envs.js';
import { PaymentSessionDto } from './dto/payment-session.dto.js';
import { RegisterPaymentDto } from './dto/register-payment.dto.js';
import { PaymentPaginationDto } from './dto/payment-pagination.dto.js';
import type { Request, Response } from 'express';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { NATS_SERVICE } from '../config/service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class PaymentService {
  private readonly stripe = new Stripe(envs.stripeSecret);

  constructor(
    @Inject(NATS_SERVICE) private readonly client: ClientProxy,
    private readonly prisma: PrismaService,
  ) {}

  async createPaymentSession(paymentSessionDto: PaymentSessionDto) {
    const {
      currency,
      items,
      orderId,
      userId,
      userEmail,
      userName,
      movieTitle,
    } = paymentSessionDto;

    const totalAmount = Number(
      items
        .reduce((acc, item) => acc + item.price * item.quantity, 0)
        .toFixed(2),
    );

    const lineItems = items.map((item) => ({
      price_data: {
        currency,
        product_data: {
          name: item.name,
        },
        unit_amount: Math.round(item.price * 100),
      },
      quantity: item.quantity,
    }));

    const successUrl = `${envs.frontendUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}&orderId=${encodeURIComponent(orderId)}`;
    const cancelUrl = `${envs.frontendUrl}/payment-cancel?orderId=${encodeURIComponent(orderId)}`;

    const session = await this.stripe.checkout.sessions.create({
      allowed_payment_method_types: ['card'],
      wallet_options: {
        link: {
          display: 'never',
        },
      },
      payment_intent_data: {
        metadata: {
          orderId,
        },
      },
      metadata: {
        orderId,
      },
      line_items: lineItems,
      mode: 'payment',
      success_url: successUrl,
      cancel_url: cancelUrl,
    });

    if (!session.url) {
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Could not create the payment session',
      });
    }

    const payment = await this.prisma.payment.upsert({
      where: { orderId },
      create: {
        orderId,
        userId: userId ?? null,
        userEmail: userEmail ?? null,
        userName: userName ?? null,
        movieTitle: movieTitle ?? items.map((i) => i.name).join(', '),
        amount: totalAmount,
        currency,
        status: 'PENDING',
        paymentMethod: 'STRIPE',
        stripeSessionId: session.id,
      },
      update: {
        stripeSessionId: session.id,
        amount: totalAmount,
        currency,
      },
    });

    return {
      cancelUrl: session.cancel_url,
      successUrl: session.success_url,
      url: session.url,
      sessionId: session.id,
      paymentId: payment.id,
    };
  }

  async registerPayment(dto: RegisterPaymentDto) {
    const stripePaymentId =
      dto.stripePaymentId || `pay_${Date.now()}_${dto.orderId.slice(0, 8)}`;
    const receiptUrl =
      dto.receiptUrl || `${envs.frontendUrl}/payments?orderId=${dto.orderId}`;

    const payment = await this.prisma.payment.upsert({
      where: { orderId: dto.orderId },
      create: {
        orderId: dto.orderId,
        userId: dto.userId ?? null,
        userEmail: dto.userEmail ?? null,
        userName: dto.userName ?? null,
        movieTitle: dto.movieTitle ?? 'Renta de película',
        amount: dto.amount,
        currency: dto.currency ?? 'mxn',
        status: 'PAID',
        paymentMethod: dto.paymentMethod ?? 'DIRECT',
        stripePaymentId,
        receiptUrl,
        paidAt: new Date(),
      },
      update: {
        status: 'PAID',
        paymentMethod: dto.paymentMethod ?? 'DIRECT',
        stripePaymentId,
        receiptUrl,
        paidAt: new Date(),
      },
    });

    this.client.emit('payment.succeeded', {
      stripePaymentId,
      orderId: dto.orderId,
      receipUrl: receiptUrl,
    });

    if (payment.userEmail) {
      this.client.emit('mail.payment.succeeded', {
        email: payment.userEmail,
        userName: payment.userName ?? undefined,
        orderId: payment.orderId,
        movieTitle: payment.movieTitle ?? undefined,
        amount: payment.amount,
        currency: payment.currency,
        receiptUrl: payment.receiptUrl,
      });
    }

    return payment;
  }

  async confirmPaymentSession(sessionId: string) {
    const session = await this.stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['payment_intent.latest_charge'],
    });

    if (session.payment_status !== 'paid') {
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: `Payment session status is ${session.payment_status}`,
      });
    }

    const paymentIntent = session.payment_intent as Stripe.PaymentIntent | null;
    const latestCharge = paymentIntent?.latest_charge as Stripe.Charge | null;
    const orderId =
      session.metadata?.orderId || paymentIntent?.metadata?.orderId;

    if (!orderId) {
      throw new RpcException({
        status: HttpStatus.BAD_REQUEST,
        message: 'OrderId missing in Stripe session metadata',
      });
    }

    const existing = await this.prisma.payment.findUnique({
      where: { orderId },
    });

    const stripePaymentId =
      latestCharge?.id || paymentIntent?.id || session.id;
    const receiptUrl =
      latestCharge?.receipt_url ||
      `${envs.frontendUrl}/payments?orderId=${orderId}`;

    const wasAlreadyPaid = existing?.status === 'PAID';

    const payment = await this.prisma.payment.upsert({
      where: { orderId },
      create: {
        orderId,
        userEmail: session.customer_details?.email ?? null,
        amount: (session.amount_total ?? 0) / 100,
        currency: session.currency ?? 'mxn',
        status: 'PAID',
        paymentMethod: 'STRIPE',
        stripeSessionId: session.id,
        stripePaymentId,
        receiptUrl,
        paidAt: new Date(),
      },
      update: {
        status: 'PAID',
        stripeSessionId: session.id,
        stripePaymentId,
        receiptUrl,
        paidAt: existing?.paidAt ?? new Date(),
      },
    });

    this.client.emit('payment.succeeded', {
      stripePaymentId,
      orderId,
      receipUrl: receiptUrl,
    });

    if (!wasAlreadyPaid && payment.userEmail) {
      this.client.emit('mail.payment.succeeded', {
        email: payment.userEmail,
        userName: payment.userName ?? undefined,
        orderId: payment.orderId,
        movieTitle: payment.movieTitle ?? undefined,
        amount: payment.amount,
        currency: payment.currency,
        receiptUrl: payment.receiptUrl,
      });
    }

    return payment;
  }

  async findAll(paginationDto: PaymentPaginationDto) {
    const { page = 1, limit = 20, userId, status } = paginationDto;
    const where = {
      ...(userId ? { userId } : {}),
      ...(status ? { status } : {}),
    };

    const total = await this.prisma.payment.count({ where });
    const lastPage = Math.max(1, Math.ceil(total / limit));

    return {
      data: await this.prisma.payment.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      meta: {
        total,
        page,
        lastPage,
      },
    };
  }

  async findByOrder(orderId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { orderId },
    });

    if (!payment) {
      throw new RpcException({
        status: HttpStatus.NOT_FOUND,
        message: `Payment for order ${orderId} not found`,
      });
    }

    return payment;
  }

  async cancelPaymentByOrder(orderId: string) {
    const existing = await this.prisma.payment.findUnique({
      where: { orderId },
    });
    if (!existing || existing.status !== 'PENDING') {
      return existing;
    }
    return this.prisma.payment.update({
      where: { orderId },
      data: { status: 'CANCELLED' },
    });
  }

  async stripeWebhook(req: RawBodyRequest<Request>, res: Response) {
    const sig = req.headers['stripe-signature'];

    if (!sig || !req.rawBody) {
      return res
        .status(400)
        .send('Webhook Error: missing signature or raw body');
    }

    let event: Stripe.Event;

    try {
      event = this.stripe.webhooks.constructEvent(
        req.rawBody,
        sig,
        envs.stripeEndpointSecret,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return res.status(400).send(`Webhook Error: ${message}`);
    }

    switch (event.type) {
      case 'charge.succeeded': {
        const chargeSucceeded = event.data.object;
        const orderId = chargeSucceeded.metadata.orderId;
        const receiptUrl =
          chargeSucceeded.receipt_url ||
          `${envs.frontendUrl}/payments?orderId=${orderId}`;

        const payload = {
          stripePaymentId: chargeSucceeded.id,
          orderId,
          receipUrl: receiptUrl,
        };

        if (orderId) {
          const existing = await this.prisma.payment.findUnique({
            where: { orderId },
          });
          const wasAlreadyPaid = existing?.status === 'PAID';

          const payment = await this.prisma.payment.upsert({
            where: { orderId },
            create: {
              orderId,
              amount: chargeSucceeded.amount / 100,
              currency: chargeSucceeded.currency,
              status: 'PAID',
              paymentMethod: 'STRIPE',
              stripePaymentId: chargeSucceeded.id,
              receiptUrl,
              paidAt: new Date(),
            },
            update: {
              status: 'PAID',
              stripePaymentId: chargeSucceeded.id,
              receiptUrl,
              paidAt: existing?.paidAt ?? new Date(),
            },
          });

          if (!wasAlreadyPaid && payment.userEmail) {
            this.client.emit('mail.payment.succeeded', {
              email: payment.userEmail,
              userName: payment.userName ?? undefined,
              orderId: payment.orderId,
              movieTitle: payment.movieTitle ?? undefined,
              amount: payment.amount,
              currency: payment.currency,
              receiptUrl: payment.receiptUrl,
            });
          }
        }

        this.client.emit('payment.succeeded', payload);
        break;
      }
      default:
        break;
    }

    return res.status(200).json({ received: true });
  }
}
