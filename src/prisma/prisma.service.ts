import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger('PaymentsPrismaService');

  async onModuleInit() {
    await this.$connect();
    this.logger.log('SQLite connected (payments.db)');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
