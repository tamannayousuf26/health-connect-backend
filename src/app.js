import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { prisma } from './db.js';
import { openapi } from './docs/openapi.js';
import { errorHandler, notFound } from './middleware/error.js';
import adminRoutes from './modules/admin/admin.routes.js';
import appointmentRoutes from './modules/appointments/appointments.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import branchRoutes from './modules/branches/branches.routes.js';
import doctorRoutes from './modules/doctors/doctors.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import queueRoutes from './modules/queue/queue.routes.js';

// app is separate from index.js so tests can import it without starting a server
const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());

app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'up' });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'error', database: 'down' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'Health Connect API' }));

app.use(notFound);
app.use(errorHandler);

export default app;
