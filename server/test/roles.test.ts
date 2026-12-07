import { describe, expect, it } from 'vitest';
import { hasForumRole } from '../src/auth/roles.js';
import { signMemberToken, verifyMemberToken } from '../src/auth/tokens.js';

describe('hasForumRole', () => {
  it('lets a role pass its level and lower ones', () => {
    expect(hasForumRole('admin', 'admin')).toBe(true);
    expect(hasForumRole('owner', 'admin')).toBe(true);
    expect(hasForumRole('admin', 'member')).toBe(true);
  });

  it('stops lower roles', () => {
    expect(hasForumRole('member', 'moderator')).toBe(false);
    expect(hasForumRole('moderator', 'admin')).toBe(false);
    expect(hasForumRole('admin', 'owner')).toBe(false);
  });

});

describe('member tokens', () => {
  it('round-trips on the same forum', async () => {
    const token = await signMemberToken('forum-a', { sub: 'm1', role: 'admin' });
    await expect(verifyMemberToken('forum-a', token)).resolves.toEqual({ sub: 'm1', role: 'admin' });
  });

  it('rejects tokens from other forums', async () => {
    const token = await signMemberToken('forum-a', { sub: 'm1', role: 'admin' });
    await expect(verifyMemberToken('forum-b', token)).rejects.toThrow();
  });
});
