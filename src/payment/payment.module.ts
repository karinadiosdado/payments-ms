import { Module } from '@nestjs/common';
import { PaymentService } from './payment.service.js';
import { PaymentController } from './payment.controller.js';
import { NatsModule } from '../transports/nats.module.js';

@Module({
  imports: [NatsModule],
  controllers: [PaymentController],
  providers: [PaymentService],
})
export class PaymentModule {}
