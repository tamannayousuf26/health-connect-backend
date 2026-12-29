import { z } from 'zod';
import { dateOnly, idParams, uuid } from '../../lib/validation.js';
import * as availabilityService from './availability.service.js';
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

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:mm');
const availabilityParams = z.object({ id: uuid, slotId: uuid });
const availabilityBody = z
  .object({
    startTime: time.optional(),
    endTime: time.optional(),
    slotMinutes: z.number().int().min(5).max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change');

export async function availability(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ availability: await availabilityService.listAvailability(req.user, id) });
}

export async function changeAvailability(req, res) {
  const { id, slotId } = availabilityParams.parse(req.params);
  const changes = availabilityBody.parse(req.body);
  res.json(await availabilityService.updateAvailability(req.user, id, slotId, changes));
}
