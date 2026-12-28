import { Router } from 'express';
import { apiNotFound } from '../middleware/http.js';
import { createAdminRoutes } from './adminRoutes.js';
import { createPublicRoutes } from './publicRoutes.js';

export function createApiRouter(services) {
  const api = Router();
  api.use(createPublicRoutes(services));
  api.use('/admin', createAdminRoutes(services));
  api.use(apiNotFound);
  return api;
}
