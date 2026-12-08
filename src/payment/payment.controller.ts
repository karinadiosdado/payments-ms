import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import { PaymentService } from './payment.service.js';
import { PaymentSessionDto } from './dto/payment-session.dto.js';
import { RegisterPaymentDto } from './dto/register-payment.dto.js';
import { PaymentPaginationDto } from './dto/payment-pagination.dto.js';
import type { Request, Response } from 'express';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @MessagePattern('create.payment.session')
  createPaymentSession(@Payload() paymentSessionDto: PaymentSessionDto) {
    return this.paymentService.createPaymentSession(paymentSessionDto);
  }

  @MessagePattern('registerPayment')
  registerPayment(@Payload() registerPaymentDto: RegisterPaymentDto) {
    return this.paymentService.registerPayment(registerPaymentDto);
  }

  @MessagePattern('confirm.payment.session')
  confirmPaymentSession(@Payload() payload: { sessionId: string } | string) {
    const sessionId =
      typeof payload === 'string' ? payload : payload.sessionId;
    return this.paymentService.confirmPaymentSession(sessionId);
  }

  @MessagePattern('findAllPayments')
  findAll(@Payload() paginationDto: PaymentPaginationDto) {
    return this.paymentService.findAll(paginationDto);
  }

  @MessagePattern('findPaymentByOrder')
  findByOrder(@Payload() payload: { orderId: string } | string) {
    const orderId = typeof payload === 'string' ? payload : payload.orderId;
    return this.paymentService.findByOrder(orderId);
  }

  @EventPattern('payment.cancelled')
  cancelPaymentByOrder(@Payload() payload: { orderId: string }) {
    return this.paymentService.cancelPaymentByOrder(payload.orderId);
  }

  @Get('success')
  success() {
    return {
      ok: true,
      message: 'Payment successful',
    };
  }

  @Get('cancel')
  cancel() {
    return {
      ok: true,
      message: 'Payment cancelled',
    };
  }

  @Post('webhook')
  async stripeWebhook(@Req() req: Request, @Res() res: Response) {
    return this.paymentService.stripeWebhook(req, res);
  }
}
