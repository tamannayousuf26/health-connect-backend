import { Router } from 'express';
import { verifyToken } from '../../middleware/auth.js';
import { list, slots } from './doctors.controller.js';

const router = Router();

router.use(verifyToken);
router.get('/', list);
router.get('/:id/slots', slots);

export default router;
