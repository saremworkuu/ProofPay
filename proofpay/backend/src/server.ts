import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';
import { projectsRouter } from './routes/projects';
import { featuresRouter } from './routes/features';
import { disputesRouter } from './routes/disputes';
import { recordsRouter } from './routes/records';
import { notificationsRouter } from './routes/notifications';
import { settingsRouter } from './routes/settings';
import { reportsRouter } from './routes/reports';
import { startSweeper } from './services/sweeper';
import { errorHandler } from './middleware/errors';

const app = express();
app.disable('x-powered-by');

const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow server-to-server requests (e.g. CI test runner) with no Origin header.
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      // Other sites get no CORS headers, so the browser blocks them (not a server error).
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Runner-Secret'],
  })
);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'proofpay-backend' });
});

app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/projects', featuresRouter);
app.use('/api/disputes', disputesRouter);
app.use('/api/records', recordsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/reports', reportsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });
});

app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    console.log(`ProofPay backend listening on http://localhost:${port}`);
  });
  // Review-window warnings and the 7-day reviewer fallback (FR-9.1, FR-7.7).
  startSweeper();
}

export { app };
