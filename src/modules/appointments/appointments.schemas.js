import { z } from 'zod';
import { dateOnly, uuid } from '../../lib/validation.js';

export const bookSchema = z.object({
  doctorId: uuid,
  branchId: uuid,
  scheduledStart: z.iso.datetime({ offset: true, message: 'Pick a valid time' }).transform((s) => new Date(s)),
  // only used when a receptionist books for a patient
  patientId: uuid.optional(),
});

export const listSchema = z.object({
  date: dateOnly.optional(),
  branchId: uuid.optional(),
  search: z.string().trim().max(100).optional(),
});
