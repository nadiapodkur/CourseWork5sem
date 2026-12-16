import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config.js';
import { ConsoleMailer, type Mailer } from './lib/mailer.js';
import { platformOnly, loadMember } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/error.js';
import { requireTenant, resolveTenant } from './middleware/tenant.js';
import { createAuthRouter } from './routes/auth.js';
import { createAdminRouter, createCatalogRouter, createForumsRouter } from './routes/forums.js';
import { healthRouter } from './routes/health.js';
import { createSectionsRouter } from './routes/sections.js';
import { createMemberRouter } from './routes/members.js';
import { createTopicsRouter } from './routes/topics.js';
import { createPostsRouter } from './routes/posts.js';
import { createReportsRouter } from './routes/reports.js';
import { createSearchRouter } from './routes/search.js';
import { createAuditRouter } from './routes/audit.js';
import { createForumStatsRouter } from './routes/forumStats.js';


export interface AppDeps {
  mailer?: Mailer;
}

/** Builds the Express application. Kept separate from `listen` so tests can import it. */
export function createApp(deps: AppDeps = {}) {
  const mailer = deps.mailer ?? new ConsoleMailer();
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.CLIENT_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: config.NODE_ENV === 'test' ? 10_000 : 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  );

  app.use('/health', healthRouter);

  // Everything under /api knows which forum (if any) it is talking to.
  const api = express.Router();
  api.use(resolveTenant);
  api.get('/', (req, res) => {
    res.json({ name: 'forum-builder', tenant: req.tenant?.subdomain ?? null });
  });

  // Platform-level API (bare domain only)
  api.use('/auth', platformOnly, createAuthRouter(mailer));
  api.use('/forums', platformOnly, createForumsRouter());
  api.use('/admin', platformOnly, createAdminRouter());
  api.use('/catalog', platformOnly, createCatalogRouter());
  api.use('/members', requireTenant, loadMember, createMemberRouter());

  // Forum-level API (forum subdomain or custom domain only)
  api.use('/sections', requireTenant, loadMember, createSectionsRouter());
  api.use('/topics', requireTenant, loadMember, createTopicsRouter());
  api.use('/posts', requireTenant, loadMember, createPostsRouter());
  api.use('/reports', requireTenant, loadMember, createReportsRouter());
  api.use('/search', requireTenant, createSearchRouter());
  api.use('/audit', requireTenant, loadMember, createAuditRouter());
  api.use('/stats', requireTenant, loadMember, createForumStatsRouter());

  app.use('/api', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
