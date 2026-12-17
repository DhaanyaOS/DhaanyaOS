import { app } from './app.js';
import { env, getAllowedOrigins } from './config/env.js';
import {
  startStockReportScheduler,
  stopStockReportScheduler,
} from './lib/stock-reports-scheduler.js';

const server = app.listen(env.PORT, () => {
  console.log(`[DhaanyaOS API] Server running on port ${env.PORT}`);
  console.log(`[DhaanyaOS API] Environment: ${env.NODE_ENV}`);
  console.log(`[DhaanyaOS API] Allowed Web Origins: ${getAllowedOrigins().join(', ')}`);
  console.log(`[DhaanyaOS API] Health Endpoint: http://localhost:${env.PORT}/api/health`);
  if (env.NODE_ENV !== 'test') {
    startStockReportScheduler();
  }
});

// Graceful shutdown handling
function handleShutdown(signal: string) {
  console.log(`\n[DhaanyaOS API] Received ${signal}. Closing HTTP server...`);
  stopStockReportScheduler();
  server.close(() => {
    console.log('[DhaanyaOS API] HTTP server closed gracefully.');
    process.exit(0);
  });

  // Force close after 5 seconds if not closed
  setTimeout(() => {
    console.error('[DhaanyaOS API] Forcing shutdown.');
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

