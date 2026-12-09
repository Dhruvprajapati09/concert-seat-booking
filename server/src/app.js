import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // correct client IPs for rate limiting behind a load balancer
  app.use(cors());
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', routes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.status) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side' });
  });
  return app;
}
