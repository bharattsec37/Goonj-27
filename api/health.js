/**
 * GET /api/health
 * Dedicated endpoint file so Vercel's daily cron ("/api/health") resolves directly.
 */
import healthHandler from './_routes/health.js';

export default healthHandler;
