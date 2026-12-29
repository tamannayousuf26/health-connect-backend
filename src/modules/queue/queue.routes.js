import { Router } from 'express';
import { requireRole, verifyToken } from '../../middleware/auth.js';
import { advance, patients, snapshot } from './queue.controller.js';

const router = Router();

router.use(verifyToken);
router.get('/:doctorId', snapshot);
router.get('/:doctorId/patients', requireRole('doctor', 'receptionist', 'admin'), patients);
router.post('/:doctorId/advance', requireRole('doctor'), advance);

export default router;
