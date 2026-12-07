import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import z from 'zod';
import { config } from '../config.js';
import { requireForumRole } from '../middleware/auth.js';
import * as members from '../services/members.js';

const RegisterBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().trim().min(8, 'min_8').max(128),
  displayName: z.string().trim().min(1).max(60),
});

const LoginBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export function createMemberRouter() {
  const router = Router();

  const credentialLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.NODE_ENV === 'test' ? 1_000 : 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {error: 'too_many_requests'},
  });

  router.post('/register', credentialLimit, async (req, res) => {
    const body = RegisterBody.parse(req.body);
    const session = await members.registerMember(req.tenant!, body);
    res.status(201).json(session);
  });

  router.post('/login', credentialLimit, async (req, res) => {
    const body = LoginBody.parse(req.body);
    const session = await members.loginMember(req.tenant!, body);
    res.json(await members.loginMember(req.tenant!, body));
  });

  router.get('/me', requireForumRole('member'), async (req, res) => {
    res.json({member: await members.getMember(req.tenant!.schemaName, req.member!.sub)})
  });

  return router;
}
