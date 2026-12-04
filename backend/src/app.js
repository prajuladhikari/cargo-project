import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import routes from './routes/index.js';
import { errorHandler, notFound } from './middleware/error.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // crossOriginResourcePolicy lets the React app (a different origin in dev) display uploaded images
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim());
  app.use(cors({ origin: origins }));

  app.use(express.json({ limit: '100kb' }));
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads'), { maxAge: '7d' }));

  app.use('/api', routes);
  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
