import { Forum } from "../services/provisioning.js";

export const FORUM_ROLES = ['member', 'moderator', 'admin', 'owner'] as const;

export type ForumRole = (typeof FORUM_ROLES)[number];

export function hasForumRole(role: ForumRole, min: ForumRole): boolean {
  return FORUM_ROLES.indexOf(role) >= FORUM_ROLES.indexOf(min);
}
