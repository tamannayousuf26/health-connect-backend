import { Router } from 'express';
import { prisma } from '../../db.js';
import { verifyToken } from '../../middleware/auth.js';

const router = Router();

router.get('/', verifyToken, async (req, res) => {
  const branches = await prisma.branch.findMany({
    select: { id: true, name: true, address: true, phone: true },
    orderBy: { name: 'asc' },
  });
  res.json({ branches });
});

export default router;
