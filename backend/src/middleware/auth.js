import { forbidden } from '../lib/errors.js';

export function createAuthMiddleware(authService) {
  const requireAdmin = async (req, res, next) => {
    try {
      req.admin = await authService.authenticate(req.headers.cookie);
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireSuper = (req, res, next) =>
    req.admin?.is_super ? next() : next(forbidden());

  return { requireAdmin, requireSuper };
}
