import { Router } from 'express';
import { requireRole, verifyToken } from '../../middleware/auth.js';
import { availability, changeAvailability, list, slots } from './doctors.controller.js';

const router = Router();

router.use(verifyToken);
router.get('/', list);
router.get('/:id/slots', slots);
router.get('/:id/availability', requireRole('doctor', 'admin'), availability);
router.patch('/:id/availability/:slotId', requireRole('doctor', 'admin'), changeAvailability);

export default router;
