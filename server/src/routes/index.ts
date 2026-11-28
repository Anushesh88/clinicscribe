// Builds the Express app: API routes, the built web app (web/dist) and error handling.
// Owned by Backend/DevOps.
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import type { Store } from '../db.ts';
import { aiRouter } from './ai.ts';
import type { AiEngine } from './ai.ts';
import { patientsRouter } from './patients.ts';
import { HttpError, logPath, redactSecrets } from './util.ts';
import { visitsRouter } from './visits.ts';

export interface AppOptions {
  store: Store;
  ai: AiEngine;
  version: string;
  /** Absolute path to the Vite build output (web/dist). */
  webDist: string;
  /** Set false to silence the per-request log line (tests). */
  log?: boolean;
}

const HEALTHCHECK_HEADER = 'x-clinicscribe-healthcheck';

export function createApp(opts: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'weak');

  // One line per request: method, path (no query string), status, duration. Never bodies or env.
  if (opts.log !== false) {
    app.use((req, res, next) => {
      const start = process.hrtime.bigint();
      let logged = false;
      const done = () => {
        if (logged || req.get(HEALTHCHECK_HEADER)) return;
        logged = true;
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        const status = res.writableFinished ? String(res.statusCode) : 'aborted';
        console.log(`${req.method} ${logPath(req.originalUrl)} ${status} ${ms.toFixed(0)}ms`);
      };
      res.on('finish', done);
      res.on('close', done);
      next();
    });
  }

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
    });
    next();
  });

  // ---- API ----
  app.use('/api', express.json({ limit: '2mb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', aiRouter(opts.ai, opts.version));
  app.use('/api/patients', patientsRouter(opts.store));
  app.use('/api/visits', visitsRouter(opts.store));
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `No API route for ${req.method} ${logPath(req.originalUrl)}.` });
  });

  // ---- Web app (production build) ----
  const indexHtml = path.join(opts.webDist, 'index.html');
  app.use(
    express.static(opts.webDist, {
      index: false,
      setHeaders(res, filePath) {
        // Vite fingerprints everything under /assets, so it can be cached forever.
        const rel = path.relative(opts.webDist, filePath).split(path.sep);
        if (rel[0] === 'assets') res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );

  // SPA fallback: any other GET that isn't a file gets index.html (or the dev hint page).
  app.get('*', (req, res) => {
    if (path.extname(req.path)) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    res.set('Cache-Control', 'no-cache');
    if (existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.type('html').send(DEV_PAGE);
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // ---- Errors: always JSON { error } ----
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, ...err.extra });
      return;
    }
    const e = (err ?? {}) as { type?: string; status?: number; expose?: boolean; message?: string; stack?: string };
    if (e.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Request body is not valid JSON.' });
      return;
    }
    if (e.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body is too large.' });
      return;
    }
    if (typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
      res.status(e.status).json({ error: e.expose && e.message ? e.message : 'Bad request.' });
      return;
    }
    const detail = (e.stack ?? String(err)).split('\n').slice(0, 6).join('\n');
    console.error(`Error in ${req.method} ${logPath(req.originalUrl)}: ${redactSecrets(detail)}`);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}

const DEV_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ClinicScribe API</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5; color: #1f2933; }
  code { background: #f1f3f5; padding: 0.1rem 0.3rem; border-radius: 4px; }
  a { color: #0b6e4f; }
</style>
</head>
<body>
<h1>ClinicScribe API is running</h1>
<p>The web app has not been built, so this server only answers <code>/api/*</code>.</p>
<ul>
  <li><strong>Development:</strong> run <code>npm run dev</code> and open the Vite dev server at
    <a href="http://localhost:5173">http://localhost:5173</a>.</li>
  <li><strong>Production:</strong> run <code>npm run build</code>, then reload this page.</li>
</ul>
<p>API health: <a href="/api/health">/api/health</a></p>
</body>
</html>`;
