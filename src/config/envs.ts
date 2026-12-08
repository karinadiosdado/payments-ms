import * as dotenv from 'dotenv';
import joi from 'joi';

dotenv.config({ path: ['payments-ms/.env', '.env'] });

interface EnVars {
  PORT: number;
  STRIPE_SECRET: string;
  STRIPE_SUCCESS_URL: string;
  STRIPE_CANCEL_URL: string;
  STRIPE_ENDPOINT_SECRET: string;
  NATS_SERVERS: string;
  DATABASE_URL: string;
  FRONTEND_URL: string;
}

const envsSchema = joi
  .object<EnVars>({
    PORT: joi.number().integer().min(1).max(65535).required(),
    STRIPE_SECRET: joi.string().required(),
    STRIPE_SUCCESS_URL: joi.string().required(),
    STRIPE_CANCEL_URL: joi.string().required(),
    STRIPE_ENDPOINT_SECRET: joi.string().required(),
    NATS_SERVERS: joi.string().required(),
    DATABASE_URL: joi.string().default('file:./payments.db'),
    FRONTEND_URL: joi.string().default('http://localhost:4200'),
  })
  .unknown(true);

const result = envsSchema.validate(process.env, { abortEarly: false });

if (result.error) {
  throw new Error(`Config validation error: ${result.error.message}`);
}

const envVars = result.value;

export const envs = {
  port: envVars.PORT,
  stripeSecret: envVars.STRIPE_SECRET,
  stripeSuccessUrl: envVars.STRIPE_SUCCESS_URL,
  stripeCancelUrl: envVars.STRIPE_CANCEL_URL,
  stripeEndpointSecret: envVars.STRIPE_ENDPOINT_SECRET,
  natsServers: envVars.NATS_SERVERS,
  databaseUrl: envVars.DATABASE_URL,
  frontendUrl: envVars.FRONTEND_URL,
} as const;
