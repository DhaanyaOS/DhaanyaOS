import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env, isAllowedOrigin } from './config/env.js';
import { healthRouter } from './routes/health.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { businessRouter } from './routes/business.routes.js';
import { warehouseRouter } from './routes/warehouse.routes.js';
import { invitationRouter } from './routes/invitation.routes.js';
import { employeeRouter } from './routes/employee.routes.js';
import { commodityRouter } from './routes/commodity.routes.js';
import { commoditySubmissionRouter } from './routes/commodity-submission.routes.js';
import { stockSubmissionRouter } from './routes/stock-submission.routes.js';
import { stockRouter } from './routes/stock.routes.js';
import { stockHistoryRouter } from './routes/stock-history.routes.js';
import { stockReportsRouter } from './routes/stock-reports.routes.js';
import { warehouseStockHistoryRouter } from './routes/warehouse-stock-history.routes.js';
import { adminDashboardRouter } from './routes/admin/admin-dashboard.routes.js';
import { adminBusinessesRouter } from './routes/admin/admin-businesses.routes.js';
import { adminOnboardingRouter } from './routes/admin/admin-onboarding.routes.js';
import { adminReportsMonitorRouter } from './routes/admin/admin-reports-monitor.routes.js';
import { adminSupportRouter, clientSupportRouter } from './routes/admin/admin-support.routes.js';
import { adminTeamRouter } from './routes/admin/admin-team.routes.js';
import { adminConfigRouter } from './routes/admin/admin-config.routes.js';
import { adminBillingRouter } from './routes/admin/admin-billing.routes.js';
import { adminSecurityRouter } from './routes/admin/admin-security.routes.js';
import { supportInspectionMiddleware } from './middleware/support-inspection.js';
import { notFoundHandler } from './middleware/not-found.js';
import { errorHandler } from './middleware/error-handler.js';

export function createApp(): Express {
  const app = express();

  // Security HTTP headers
  app.use(helmet());

  // CORS restricted to configured frontend origin(s)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || isAllowedOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Support-Business-Id'],
    })
  );

  // Parse JSON request bodies
  app.use(express.json());

  // Parse URL-encoded request bodies
  app.use(express.urlencoded({ extended: true }));

  // Lightweight development request logger
  if (env.NODE_ENV === 'development') {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        const duration = Date.now() - start;
        console.log(
          `[HTTP] ${req.method} ${req.originalUrl} ${res.statusCode} (${duration}ms)`
        );
      });
      next();
    });
  }

  // Consented Read-Only Support Inspection enforcement on tenant `/api/*` requests
  app.use('/api', supportInspectionMiddleware);

  // Root & Health Routes
  app.use('/', healthRouter);
  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/businesses', businessRouter);
  app.use('/api/warehouses', warehouseRouter);
  app.use('/api/invitations', invitationRouter);
  app.use('/api/employees', employeeRouter);
  app.use('/api/commodities', commodityRouter);
  app.use('/api/commodity-submissions', commoditySubmissionRouter);
  app.use('/api/stock-submissions', stockSubmissionRouter);
  app.use('/api/stock', warehouseStockHistoryRouter);
  app.use('/api/stock', stockReportsRouter);
  app.use('/api/stock', stockHistoryRouter);
  app.use('/api/stock', stockRouter);

  // Client Support (Feedback, Error Reporting & Owner Inspection Consent)
  app.use('/api/support', clientSupportRouter);

  // Platform Operator & Root Governance Routes (JWT + platform_admins RBAC)
  app.use('/api/admin/overview', adminDashboardRouter);
  app.use('/api/admin/businesses', adminBusinessesRouter);
  app.use('/api/admin/onboarding', adminOnboardingRouter);
  app.use('/api/admin/reports', adminReportsMonitorRouter);
  app.use('/api/admin/support', adminSupportRouter);
  app.use('/api/admin/team', adminTeamRouter);
  app.use('/api/admin/config', adminConfigRouter);
  app.use('/api/admin/billing', adminBillingRouter);
  app.use('/api/admin/security', adminSecurityRouter);

  // Centralized 404 handler
  app.use(notFoundHandler);

  // Centralized error handler
  app.use(errorHandler);

  return app;
}

export const app = createApp();
