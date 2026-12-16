export const FORUM_ROLES = ['member', 'moderator', 'admin', 'owner'] as const;

export type ForumRole = (typeof FORUM_ROLES)[number];

export function hasForumRole(role: ForumRole, min: ForumRole): boolean {
  return FORUM_ROLES.indexOf(role) >= FORUM_ROLES.indexOf(min);
}

export function outranks(actor: ForumRole, target: ForumRole): boolean {
  return FORUM_ROLES.indexOf(actor) > FORUM_ROLES.indexOf(target);
}
