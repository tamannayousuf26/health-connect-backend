import { z } from 'zod';
import { dhakaDate } from '../../lib/time.js';
import { dateOnly, idParams, uuid } from '../../lib/validation.js';
import * as queueService from './queue.service.js';

const doctorParams = z.object({ doctorId: uuid });
const dateQuery = z.object({ date: dateOnly.default(() => dhakaDate()) });

export async function checkIn(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ appointment: await queueService.checkIn(req.user, id) });
}

export async function noShow(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ appointment: await queueService.markNoShow(req.user, id) });
}

export async function snapshot(req, res) {
  const { doctorId } = doctorParams.parse(req.params);
  const { date } = dateQuery.parse(req.query);
  res.json(await queueService.getSnapshot(doctorId, date));
}

export async function patients(req, res) {
  const { doctorId } = doctorParams.parse(req.params);
  const { date } = dateQuery.parse(req.query);
  res.json({ patients: await queueService.listQueuePatients(req.user, doctorId, date) });
}

export async function advance(req, res) {
  const { doctorId } = doctorParams.parse(req.params);
  res.json(await queueService.advanceQueue(req.user, doctorId));
}
