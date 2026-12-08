import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { PaymentModule } from './payment/payment.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [PrismaModule, PaymentModule],
  controllers: [],
  providers: [],
})
export class AppModule {}
