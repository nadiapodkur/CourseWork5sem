import bcrypt from 'bcryptjs';

/** bcrypt cost factor (ТЗ п. 4.1.2.3). 12 rounds ≈ 200–300 ms per hash on a modern CPU. */
const ROUNDS = 12;

/** Hash used to keep login timing the same when the email does not exist. */
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', ROUNDS);

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

/** Compares a password with a stored hash. Pass `null` for unknown users: still spends the same time. */
export async function verifyPassword(plain: string, hash: string | null): Promise<boolean> {
  const ok = await bcrypt.compare(plain, hash ?? DUMMY_HASH);
  return ok && hash !== null;
}
