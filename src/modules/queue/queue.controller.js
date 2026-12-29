import { idParams } from '../../lib/validation.js';
import * as queueService from './queue.service.js';

export async function checkIn(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ appointment: await queueService.checkIn(req.user, id) });
}

export async function noShow(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ appointment: await queueService.markNoShow(req.user, id) });
}
