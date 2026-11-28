// GET/POST /api/patients, GET /api/patients/:id. Owned by Backend/DevOps.
import express from 'express';
import type { Router } from 'express';
import type { Store } from '../db.ts';
import { handle, notFound } from './util.ts';
import { parseCreatePatient } from './validate.ts';

export function patientsRouter(store: Store): Router {
  const router = express.Router();

  router.get(
    '/',
    handle((req, res) => {
      const raw = Array.isArray(req.query.q) ? req.query.q[0] : req.query.q;
      const q = typeof raw === 'string' ? raw.slice(0, 100) : '';
      res.json(store.listPatients(q));
    }),
  );

  router.post(
    '/',
    handle((req, res) => {
      const input = parseCreatePatient(req.body);
      res.status(201).json(store.createPatient({ name: input.name, age: input.age, phone: input.phone ?? null }));
    }),
  );

  router.get(
    '/:id',
    handle((req, res) => {
      const detail = store.getPatientDetail(req.params.id);
      if (!detail) notFound('Patient not found.');
      res.json(detail);
    }),
  );

  return router;
}
