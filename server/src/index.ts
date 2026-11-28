// ClinicScribe server entry point: opens the SQLite store, builds the app, listens on $PORT.
// Owned by Backend/DevOps. Run with: node --disable-warning=ExperimentalWarning server/src/index.ts
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defaultDbFile, openStore } from './db.ts';
import { createApp } from './routes/index.ts';
import { redactSecrets } from './routes/util.ts';

// Optional `.env` at the repo root (local dev). Variables already set in the environment win,
// so Docker / CI settings are never overridden. Values are never printed.
const envFile = path.resolve(import.meta.dirname, '..', '..', '.env');
if (existsSync(envFile)) {
  try {
    process.loadEnvFile(envFile);
    console.log('Loaded optional settings from .env');
  } catch {
    console.warn('Could not read .env; ignoring it.');
  }
}

// Imported after .env is loaded, so the extractor sees any optional AI keys.
const { extractSegment, llmStatus, runCommand } = await import('./extract/index.ts');

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const version = readVersion();
const webDist = path.resolve(import.meta.dirname, '..', '..', 'web', 'dist');
const store = openStore(defaultDbFile());
const app = createApp({ store, version, webDist, ai: { extractSegment, runCommand, llmStatus } });

const portEnv = Number(process.env.PORT);
const port = Number.isInteger(portEnv) && portEnv > 0 && portEnv < 65536 ? portEnv : 3000;

const server = app.listen(port, () => {
  let ai = 'built-in rules (no AI key set)';
  try {
    const s = llmStatus();
    if (s.keySet) ai = `${s.provider ?? 'LLM'}${s.model ? ` (${s.model})` : ''}, falls back to built-in rules`;
  } catch {
    ai = 'built-in rules (LLM status unavailable)';
  }
  console.log(`ClinicScribe ${version} listening on http://localhost:${port}`);
  console.log(`Patients in database: ${store.patientCount()}`);
  console.log(`Extraction: ${ai}`);
  console.log(
    existsSync(path.join(webDist, 'index.html'))
      ? 'Web app: serving web/dist'
      : 'Web app: not built. For development open http://localhost:5173 (npm run dev)',
  );
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the other process or set PORT to a free port.`);
  } else {
    console.error(`Server failed to start: ${redactSecrets(err.message)}`);
  }
  store.close();
  process.exit(1);
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(0), 3000);
  force.unref();
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
