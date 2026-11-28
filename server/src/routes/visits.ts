// POST /api/visits, GET /api/visits/:id. Owned by Backend/DevOps.
import express from 'express';
import type { Router } from 'express';
import { pendingConfirmations } from '../../../shared/types.ts';
import type { Store } from '../db.ts';
import { finalizeNote } from '../extract/note.ts';
import { badRequest, handle, notFound } from './util.ts';
import { parseSaveVisit } from './validate.ts';

export function visitsRouter(store: Store): Router {
  const router = express.Router();

  router.post(
    '/',
    handle((req, res) => {
      const input = parseSaveVisit(req.body);
      if (!store.getPatient(input.patientId)) notFound('Patient not found.');

      // Safety gate: high-stakes values (inferred teeth, fuzzy drugs, sound-alike doses)
      // must be confirmed by the doctor before anything is written to the record.
      // Alerts are recomputed here, so a note edited by hand cannot skip an allergy check.
      finalizeNote(input.note, []);
      const pending = pendingConfirmations(input.note);
      if (pending.length > 0) {
        const n = pending.length;
        badRequest(`${n} ${n === 1 ? 'item still needs' : 'items still need'} your check.`, { pending });
      }

      res.status(201).json(store.saveVisit(input));
    }),
  );

  router.get(
    '/:id',
    handle((req, res) => {
      const visit = store.getVisit(req.params.id);
      if (!visit) notFound('Visit not found.');
      res.json(visit);
    }),
  );

  return router;
}
