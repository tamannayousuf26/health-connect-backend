import { Router } from 'express';
import { prisma } from '../../db.js';
import { verifyToken } from '../../middleware/auth.js';

const router = Router();

router.use(verifyToken);

router.get('/', async (req, res) => {
  const notifications = await prisma.notification.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  res.json({ notifications });
});

router.post('/read', async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  res.status(204).end();
});

export default router;
