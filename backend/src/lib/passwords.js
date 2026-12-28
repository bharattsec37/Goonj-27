import bcrypt from 'bcryptjs';

const COST = 12;
let dummyHash = null;

export const isBcryptHash = (value) => typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);

export const hashPassword = (plain) => bcrypt.hash(plain, COST);

/**
 * Compare a password with a stored hash. When there is no hash (unknown or inactive
 * account) a dummy comparison still runs so response time does not reveal the account.
 */
export async function verifyPassword(plain, hash) {
  if (isBcryptHash(hash)) return bcrypt.compare(plain, hash);
  dummyHash ??= await bcrypt.hash('goonj-timing-equaliser', COST);
  await bcrypt.compare(plain, dummyHash);
  return false;
}
