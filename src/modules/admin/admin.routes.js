import { Router } from 'express';
import { prisma } from '../../db.js';
import { dayRange, dhakaDate } from '../../lib/time.js';
import { requireRole, verifyToken } from '../../middleware/auth.js';

const router = Router();

// today's numbers, one row per branch
router.get('/stats', verifyToken, requireRole('admin'), async (req, res) => {
  const date = dhakaDate();
  const [branches, groups] = await Promise.all([
    prisma.branch.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.appointment.groupBy({
      by: ['branchId', 'status'],
      where: { scheduledStart: dayRange(date) },
      _count: { _all: true },
    }),
  ]);

  const stats = branches.map((branch) => {
    const rows = groups.filter((g) => g.branchId === branch.id);
    const count = (...statuses) =>
      rows.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + r._count._all, 0);
    return {
      ...branch,
      total: rows.reduce((sum, r) => sum + r._count._all, 0),
      waiting: count('checked_in', 'in_consultation'),
      completed: count('completed'),
      noShow: count('no_show'),
      cancelled: count('cancelled', 'needs_reschedule'),
    };
  });
  res.json({ date, branches: stats });
});

export default router;
