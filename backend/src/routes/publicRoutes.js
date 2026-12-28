import { Router } from 'express';
import { AppError } from '../lib/errors.js';
import {
  frameAssetQuery,
  frameIdParam,
  recoverBody,
  registerBody,
  statusBody,
} from '../lib/schemas.js';
import { noStore } from '../middleware/http.js';
import { validate } from '../middleware/validate.js';

const methodNotAllowed = (req, res, next) =>
  next(new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.'));

export function createPublicRoutes(services) {
  const router = Router();

  router
    .route('/health')
    .get(noStore, async (req, res) => {
      const result = await services.public.health(req.headers.authorization);
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/public/config')
    .get(async (req, res) => {
      const result = await services.public.getConfig();
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/public/site')
    .get(async (req, res) => {
      const result = await services.site.getPublicSite();
      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/register')
    .post(noStore, validate({ body: registerBody }), async (req, res) => {
      const result = await services.public.register(req.valid.body);
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/recover')
    .post(noStore, validate({ body: recoverBody }), async (req, res) => {
      const result = await services.public.recover(req.valid.body);
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/status')
    .post(noStore, validate({ body: statusBody }), async (req, res) => {
      const result = await services.public.pollStatus(req.valid.body);
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/gallery')
    .get(async (req, res) => {
      const result = await services.public.listGallery();
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/frames')
    .get(async (req, res) => {
      const result = await services.frames.listPublic();
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
      res.status(200).json(result);
    })
    .all(methodNotAllowed);

  router
    .route('/frames/asset/:id')
    .get(validate({ params: frameIdParam, query: frameAssetQuery }), async (req, res) => {
      const asset = await services.frames.getAsset(
        req.valid.params.id,
        req.valid.query.kind,
      );
      res.setHeader('Content-Type', asset.contentType);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      res.status(200).send(asset.buffer);
    })
    .all(methodNotAllowed);

  return router;
}
