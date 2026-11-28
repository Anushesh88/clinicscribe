// Small HTTP helpers shared by the route modules. Owned by Backend/DevOps.
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Throw inside a handler to answer with `{ error: message, ...extra }` and this status. */
export class HttpError extends Error {
  status: number;
  extra: Record<string, unknown> | undefined;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.extra = extra;
  }
}

export function badRequest(message: string, extra?: Record<string, unknown>): never {
  throw new HttpError(400, message, extra);
}

export function notFound(message: string): never {
  throw new HttpError(404, message);
}

/** Wraps sync or async handlers so any throw / rejection reaches the error middleware. */
export function handle(fn: (req: Request, res: Response) => unknown): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      Promise.resolve(fn(req, res)).catch(next);
    } catch (err) {
      next(err);
    }
  };
}

const SECRET_ENV = ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'LLM_API_KEY'];

/** Removes any configured API key from a string before it is logged. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const name of SECRET_ENV) {
    const value = process.env[name];
    if (value && value.length >= 6) out = out.split(value).join('[redacted]');
  }
  return out;
}

/** Path without the query string (queries can hold patient names), truncated for the log. */
export function logPath(originalUrl: string): string {
  const p = originalUrl.split('?')[0] ?? '';
  return p.length > 200 ? `${p.slice(0, 200)}…` : p;
}
