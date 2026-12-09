import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import z from 'zod';
import { config } from '../config.js';
import { requireForumRole } from '../middleware/auth.js';
import * as members from '../services/members.js';
import * as moderation from '../services/moderation.js';

const RegisterBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().trim().min(8, 'min_8').max(128),
  displayName: z.string().trim().min(1).max(60),
});

const BanBody = z.object({
  days: z.number().int().min(1).max(36_500),
  reason: z.string().trim().max(500).optional(),
});

const RoleBody = z.object({
  role: z.enum(['member', 'moderator', 'admin']),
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
    res.json(await members.loginMember(req.tenant!, body));
  });

  router.get('/me', requireForumRole('member'), async (req, res) => {
    res.json({member: await members.getMember(req.tenant!.schemaName, req.member!.sub)})
  });

  // Moderation (ТЗ п. 4.1.4). Who may act on whom is decided in the service.
  router.get('/', requireForumRole('moderator'), async (req, res) => {
    res.json({ members: await moderation.listMembers(req.tenant!.schemaName) });
  });

  router.post('/:id/ban', requireForumRole('moderator'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = BanBody.parse(req.body);
    res.json({ member: await moderation.banMember(req.tenant!.schemaName, req.member!, id, body) });
  });

  router.delete('/:id/ban', requireForumRole('moderator'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ member: await moderation.unbanMember(req.tenant!.schemaName, req.member!, id) });
  });

  router.patch('/:id/role', requireForumRole('admin'), async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const { role } = RoleBody.parse(req.body);
    res.json({ member: await moderation.setMemberRole(req.tenant!.schemaName, req.member!, id, role) });
  });

  return router;
}
