import { rpc } from './support.js';

/** Failed-login counters live in Postgres so they survive serverless cold starts. */
export function createLoginAttemptsRepository(db) {
  const args = (ip, adminId) => ({ p_ip: ip, p_admin_id: adminId });
  return {
    async isLocked(ip, adminId) {
      return (await rpc(db, 'login_is_locked', args(ip, adminId))) === true;
    },
    async recordFailure(ip, adminId) {
      return Number(await rpc(db, 'login_record_failure', args(ip, adminId)));
    },
    async clear(ip, adminId) {
      await rpc(db, 'login_clear', args(ip, adminId));
    },
  };
}
