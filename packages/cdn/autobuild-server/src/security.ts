import type { CorsOptions } from 'cors';
import type { NextFunction, Request, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

// List of allowed domains
export const whitelist: string[] = [
  'https://sebastien-lemouillour.fr',
  'https://www.sebastien-lemouillour.fr',
  'http://localhost:5173',
];

// Define a custom error for stricter typing
export class CorsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorsError';
  }
}

// CORS configuration options
export const corsOptions: CorsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void): void => {
    const isLocalhostOrigin = /^http:\/\/localhost(?::\d+)?$/.test(origin ?? '');

    if (!origin) {
      // Some asset fetches (depending on browser/request mode) may not include Origin.
      // Allowing them keeps public CDN asset loading functional.
      callback(null, true);
    } else if (whitelist.includes(origin) || isLocalhostOrigin) {
      // Allow access if the origin is in the whitelist
      callback(null, true);
    } else {
      // Deny access if the origin is not in the whitelist
      callback(new CorsError('Access denied by CORS policy'));
    }
  },
  methods: ['GET', 'HEAD'], // Allowed HTTP methods
  allowedHeaders: ['Content-Type', 'Authorization'], // Allowed headers
};

// The limiter owns expiration; no public reset endpoint or second blocklist.
export const getRateLimiter = (options: { limit?: number; windowMs?: number } = {}) =>
  rateLimit({
    windowMs: options.windowMs ?? 10 * 60 * 1000,
    limit: options.limit ?? 1000,
    keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? 'unknown'),
    handler: (_req: Request, res: Response) => {
      res.status(429).json({ error: 'Too many requests. Retry after the rate limit window expires.' });
    },
    standardHeaders: true,
    legacyHeaders: false,
  });

// Browsers must not reinterpret package files as another content type
export const noSniffMiddleware = (_req: Request, res: Response, next: NextFunction): void => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
};

// Package files opened as documents must not run scripts with the CDN's origin
export const sandboxMiddleware = (_req: Request, res: Response, next: NextFunction): void => {
  res.setHeader('Content-Security-Policy', 'sandbox');
  next();
};

// Middleware to prevent search engine indexing
export const noIndexMiddleware = (_req: Request, res: Response, next: NextFunction): void => {
  res.setHeader('X-Robots-Tag', 'noindex');
  next();
};
