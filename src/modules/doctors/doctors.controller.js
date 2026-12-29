import { z } from 'zod';
import { dateOnly, idParams, uuid } from '../../lib/validation.js';
import * as doctorsService from './doctors.service.js';

const listQuery = z.object({ branchId: uuid.optional() });
const slotsQuery = z.object({ date: dateOnly, branchId: uuid.optional() });

export async function list(req, res) {
  res.json({ doctors: await doctorsService.listDoctors(listQuery.parse(req.query)) });
}

export async function slots(req, res) {
  const { id } = idParams.parse(req.params);
  const query = slotsQuery.parse(req.query);
  res.json({ slots: await doctorsService.getSlots(id, query) });
}
