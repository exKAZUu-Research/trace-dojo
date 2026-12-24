import { pino } from 'pino';
import { PinoPretty } from 'pino-pretty';

// Passed as a stream because pino looks up a `transport` target from its callers' paths, which `next build` source-maps
// to relative ones that Node.js cannot resolve from.
export const logger = pino(
  { level: 'trace' },
  PinoPretty({
    colorize: process.env.NODE_ENV !== 'production',
    translateTime: true,
    ignore: 'pid,hostname',
  })
);
