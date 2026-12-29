import { Router } from 'express';
import { verifyToken } from '../../middleware/auth.js';
import { login, me, register } from './auth.controller.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.get('/me', verifyToken, me);

export default router;
