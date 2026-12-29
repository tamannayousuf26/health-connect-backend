import { Router } from 'express';
import { requireRole, verifyToken } from '../../middleware/auth.js';
import { checkIn, noShow } from '../queue/queue.controller.js';
import { book, cancel, list, mine } from './appointments.controller.js';

const router = Router();

router.use(verifyToken);
router.post('/', requireRole('patient', 'receptionist'), book);
router.get('/', requireRole('receptionist', 'admin'), list);
router.get('/mine', requireRole('patient'), mine);
router.post('/:id/cancel', requireRole('patient', 'receptionist', 'admin'), cancel);
router.post('/:id/check-in', requireRole('receptionist', 'admin'), checkIn);
router.post('/:id/no-show', requireRole('receptionist', 'admin'), noShow);

export default router;
