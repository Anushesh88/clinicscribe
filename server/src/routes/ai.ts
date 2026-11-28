// GET /api/health, POST /api/extract, POST /api/command. Owned by Backend/DevOps.
// The extraction logic itself lives in server/src/extract/** (Extraction engineer) and is injected.
import express from 'express';
import type { Router } from 'express';
import type {
  CommandRequest,
  CommandResponse,
  ExtractRequest,
  ExtractResponse,
  HealthResponse,
} from '../../../shared/types.ts';
import { handle } from './util.ts';
import { parseCommand, parseExtract } from './validate.ts';

export interface AiEngine {
  extractSegment(req: ExtractRequest): Promise<ExtractResponse>;
  runCommand(req: CommandRequest): Promise<CommandResponse>;
  llmStatus(): HealthResponse['llm'];
}

export function aiRouter(ai: AiEngine, version: string): Router {
  const router = express.Router();

  router.get(
    '/health',
    handle((_req, res) => {
      // Health must stay green (Docker HEALTHCHECK) even if the LLM config is broken.
      let llm: HealthResponse['llm'] = { keySet: false, provider: null, model: null };
      try {
        llm = ai.llmStatus();
      } catch {
        // keep the "no key" default
      }
      const body: HealthResponse = { ok: true, version, llm };
      res.set('Cache-Control', 'no-store').json(body);
    }),
  );

  router.post(
    '/extract',
    handle(async (req, res) => {
      res.json(await ai.extractSegment(parseExtract(req.body)));
    }),
  );

  router.post(
    '/command',
    handle(async (req, res) => {
      res.json(await ai.runCommand(parseCommand(req.body)));
    }),
  );

  return router;
}
