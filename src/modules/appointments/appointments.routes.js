import { Router } from 'express';
import { requireRole, verifyToken } from '../../middleware/auth.js';
import { book, cancel, list, mine } from './appointments.controller.js';

const router = Router();

router.use(verifyToken);
router.post('/', requireRole('patient', 'receptionist'), book);
router.get('/', requireRole('receptionist', 'admin'), list);
router.get('/mine', requireRole('patient'), mine);
router.post('/:id/cancel', requireRole('patient', 'receptionist', 'admin'), cancel);

export default router;
