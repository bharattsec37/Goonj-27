import { SignJWT, jwtVerify } from 'jose';

export const SESSION_SECONDS = 60 * 60 * 12;

const key = (secret) => new TextEncoder().encode(secret);

/** payload: { id, role: 'admin' | 'super', pv: password version of that role } */
export function signSession(secret, payload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(key(secret));
}

export async function verifySession(secret, token) {
  const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
  return payload;
}
