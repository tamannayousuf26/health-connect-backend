import { idParams } from '../../lib/validation.js';
import { bookSchema, listSchema } from './appointments.schemas.js';
import * as appointmentsService from './appointments.service.js';

export async function book(req, res) {
  const body = bookSchema.parse(req.body);
  res.status(201).json({ appointment: await appointmentsService.bookAppointment(req.user, body) });
}

export async function mine(req, res) {
  res.json({ appointments: await appointmentsService.listMine(req.user.id) });
}

export async function list(req, res) {
  const query = listSchema.parse(req.query);
  res.json({ appointments: await appointmentsService.listForStaff(req.user, query) });
}

export async function cancel(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ appointment: await appointmentsService.cancelAppointment(req.user, id) });
}
