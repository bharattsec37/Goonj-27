import { Router } from 'express';
import { AppError, forbidden } from '../lib/errors.js';
import {
  adminsPostBody,
  approveBody,
  branchConflictPreviewBody,
  branchFinalizeBody,
  branchIdParam,
  branchImportBody,
  branchPatchBody,
  branchPostBody,
  branchStudentsDeleteBody,
  drivePutBody,
  eventIdQuery,
  eventPatchBody,
  exportQuery,
  frameDeleteBody,
  frameIdParam,
  framePatchBody,
  framePostBody,
  frameReplaceBody,
  galleryDeleteBody,
  galleryPatchBody,
  galleryPostBody,
  loginBody,
  newEventBody,
  pageQuery,
  passLimitBody,
  resetPassBody,
  rollMasterDeleteBody,
  rollMasterPostBody,
  rollMasterQuery,
  scanBody,
  setActiveBody,
  siteContentPutBody,
  siteResetBody,
  siteRevertBody,
  studentsQuery,
} from '../lib/schemas.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { noStore } from '../middleware/http.js';
import { validate } from '../middleware/validate.js';

const methodNotAllowed = (req, res, next) =>
  next(new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.'));

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function createAdminRoutes(services) {
  const router = Router();
  const { requireAdmin, requireSuper } = createAuthMiddleware(services.auth);

  router.use(noStore);

  router
    .route('/login')
    .post(validate({ body: loginBody }), async (req, res) => {
      const { cookie, admin } = await services.auth.login({
        ...req.valid.body,
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
      });
      res.setHeader('Set-Cookie', cookie);
      res.status(200).json({ ok: true, ...admin });
    })
    .all(methodNotAllowed);

  router
    .route('/logout')
    .post(async (req, res) => {
      const clearCookie = await services.auth.logout(req.headers.cookie);
      res.setHeader('Set-Cookie', clearCookie);
      res.status(200).json({ ok: true });
    })
    .all(methodNotAllowed);

  router
    .route('/me')
    .get(requireAdmin, (req, res) => {
      const { id, name, is_super } = req.admin;
      res.status(200).json({ ok: true, id, name, is_super });
    })
    .all(methodNotAllowed);

  router
    .route('/dashboard')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.event.getDashboard());
    })
    .all(methodNotAllowed);

  router
    .route('/admins')
    .get(requireAdmin, async (req, res) => {
      const admins = await services.auth.listAdmins();
      res.status(200).json({ ok: true, admins });
    })
    .post(requireAdmin, requireSuper, validate({ body: adminsPostBody }), async (req, res) => {
      const body = req.valid.body;
      if ('new_password' in body) {
        await services.auth.changeCommonPassword(req.admin, body.new_password);
        return res.status(200).json({ ok: true });
      }
      if ('new_super_password' in body) {
        const refreshedCookie = await services.auth.changeSuperPassword(
          req.admin,
          body.new_super_password,
        );
        res.setHeader('Set-Cookie', refreshedCookie);
        return res.status(200).json({ ok: true });
      }
      const created = await services.auth.addRegularAdmin(req.admin, body);
      return res.status(201).json({ ok: true, id: created.id });
    })
    .patch(requireAdmin, requireSuper, validate({ body: setActiveBody }), async (req, res) => {
      await services.auth.setAdminActive(req.admin, req.valid.body);
      res.status(200).json({ ok: true });
    })
    .all(methodNotAllowed);

  router
    .route('/students')
    .get(requireAdmin, validate({ query: studentsQuery }), async (req, res) => {
      res.status(200).json(await services.students.listStudents(req.valid.query));
    })
    .all(methodNotAllowed);

  router
    .route('/export')
    .get(requireAdmin, validate({ query: exportQuery }), async (req, res) => {
      const file = await services.students.exportStudents(req.valid.query);
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.status(200).send(file.body);
    })
    .all(methodNotAllowed);

  router
    .route('/qr')
    .get(requireAdmin, validate({ query: pageQuery }), async (req, res) => {
      res.status(200).json(await services.qr.listWaiting(req.valid.query));
    })
    .post(requireAdmin, validate({ body: approveBody }), async (req, res) => {
      res.status(200).json(await services.qr.approve(req.admin, req.valid.body));
    })
    .patch(requireAdmin, requireSuper, validate({ body: passLimitBody }), async (req, res) => {
      res.status(200).json(await services.qr.setPassLimit(req.admin, req.valid.body));
    })
    .delete(requireAdmin, validate({ body: resetPassBody }), async (req, res) => {
      res.status(200).json(await services.qr.resetPass(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/roll-master')
    .get(requireAdmin, validate({ query: rollMasterQuery }), async (req, res) => {
      res.status(200).json(await services.qr.listRollMaster(req.valid.query));
    })
    .post(requireAdmin, validate({ body: rollMasterPostBody }), async (req, res) => {
      const { status, payload } = await services.qr.addRolls(req.admin, req.valid.body);
      res.status(status).json(payload);
    })
    .delete(requireAdmin, validate({ body: rollMasterDeleteBody }), async (req, res, next) => {
      if ('all' in req.valid.body && !req.admin.is_super) {
        return next(forbidden());
      }
      return res.status(200).json(await services.qr.deleteRolls(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/gallery')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.gallery.listAll());
    })
    .post(requireAdmin, validate({ body: galleryPostBody }), async (req, res) => {
      res.status(201).json(await services.gallery.create(req.admin, req.valid.body));
    })
    .patch(requireAdmin, validate({ body: galleryPatchBody }), async (req, res) => {
      res.status(200).json(await services.gallery.updatePhoto(req.admin, req.valid.body));
    })
    .delete(requireAdmin, validate({ body: galleryDeleteBody }), async (req, res) => {
      res.status(200).json(await services.gallery.remove(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/drive')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.event.getPhotoDrive());
    })
    .put(requireAdmin, validate({ body: drivePutBody }), async (req, res) => {
      res.status(200).json(await services.event.updatePhotoDrive(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/site')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.site.getAdminSite());
    })
    .put(requireAdmin, validate({ body: siteContentPutBody }), async (req, res) => {
      res.status(200).json(await services.site.publish(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/site/revisions')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.site.listRevisions());
    })
    .all(methodNotAllowed);

  router
    .route('/site/revert')
    .post(requireAdmin, requireSuper, validate({ body: siteRevertBody }), async (req, res) => {
      res.status(200).json(await services.site.revert(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/site/reset')
    .post(requireAdmin, requireSuper, validate({ body: siteResetBody }), async (req, res) => {
      res.status(200).json(await services.site.resetToDefaults(req.admin));
    })
    .all(methodNotAllowed);

  router
    .route('/logs')
    .get(requireAdmin, validate({ query: pageQuery }), async (req, res) => {
      res.status(200).json(await services.logs.list(req.valid.query));
    })
    .all(methodNotAllowed);

  router
    .route('/event')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.event.getActiveEvent());
    })
    .patch(requireAdmin, validate({ body: eventPatchBody }), async (req, res) => {
      res.status(200).json(await services.event.updateEvent(req.admin, req.valid.body));
    })
    .post(requireAdmin, requireSuper, validate({ body: newEventBody }), async (req, res) => {
      res.status(201).json(await services.event.startNewEvent(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/branches')
    .get(requireAdmin, async (req, res) => {
      res.status(200).json(await services.event.listBranches());
    })
    .post(requireAdmin, requireSuper, validate({ body: branchPostBody }), async (req, res) => {
      res.status(201).json(await services.event.createBranch(req.admin, req.valid.body));
    })
    .patch(requireAdmin, requireSuper, validate({ body: branchPatchBody }), async (req, res) => {
      res.status(200).json(await services.event.updateBranches(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/branches/:branchId/students')
    .get(
      requireAdmin,
      validate({ params: branchIdParam, query: pageQuery }),
      async (req, res) => {
        res.status(200).json(
          await services.branchRolls.listBranchStudents({
            branchId: req.valid.params.branchId,
            ...req.valid.query,
          }),
        );
      },
    )
    .delete(
      requireAdmin,
      validate({ params: branchIdParam, body: branchStudentsDeleteBody }),
      async (req, res) => {
        res.status(200).json(
          await services.branchRolls.deleteStudents(
            req.admin,
            req.valid.params.branchId,
            req.valid.body,
          ),
        );
      },
    )
    .all(methodNotAllowed);

  router
    .route('/branches/:branchId/template')
    .get(requireAdmin, validate({ params: branchIdParam }), async (req, res) => {
      const file = await services.branchRolls.downloadTemplate(req.valid.params.branchId);
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.status(200).send(file.body);
    })
    .all(methodNotAllowed);

  router
    .route('/branches/:branchId/preview-conflicts')
    .post(
      requireAdmin,
      validate({ params: branchIdParam, body: branchConflictPreviewBody }),
      async (req, res) => {
        res.status(200).json(
          await services.branchRolls.previewConflicts(
            req.valid.params.branchId,
            req.valid.body,
          ),
        );
      },
    )
    .all(methodNotAllowed);

  router
    .route('/branches/:branchId/import')
    .post(
      requireAdmin,
      validate({ params: branchIdParam, body: branchImportBody }),
      async (req, res) => {
        res.status(200).json(
          await services.branchRolls.importBatch(
            req.admin,
            req.valid.params.branchId,
            req.valid.body,
          ),
        );
      },
    )
    .all(methodNotAllowed);

  router
    .route('/branches/:branchId/import/finalize')
    .post(
      requireAdmin,
      requireSuper,
      validate({ params: branchIdParam, body: branchFinalizeBody }),
      async (req, res) => {
        res.status(200).json(
          await services.branchRolls.finalizeReplace(
            req.admin,
            req.valid.params.branchId,
            req.valid.body,
          ),
        );
      },
    )
    .all(methodNotAllowed);

  router
    .route('/stats/branches')
    .get(requireAdmin, validate({ query: eventIdQuery }), async (req, res) => {
      res.status(200).json(await services.branchRolls.getBranchStats(req.valid.query));
    })
    .all(methodNotAllowed);

  router
    .route('/backup')
    .get(requireAdmin, validate({ query: eventIdQuery }), async (req, res) => {
      const { filename, payload } = await services.event.buildBackup(req.admin, req.valid.query);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(200).send(JSON.stringify(payload, null, 2));
    })
    .all(methodNotAllowed);

  router
    .route('/frames')
    .get(requireAdmin, requireSuper, async (req, res) => {
      res.status(200).json(await services.frames.listAdmin());
    })
    .post(requireAdmin, requireSuper, validate({ body: framePostBody }), async (req, res) => {
      res.status(201).json(await services.frames.create(req.admin, req.valid.body));
    })
    .patch(requireAdmin, requireSuper, validate({ body: framePatchBody }), async (req, res) => {
      res.status(200).json(await services.frames.updateMeta(req.admin, req.valid.body));
    })
    .delete(requireAdmin, requireSuper, validate({ body: frameDeleteBody }), async (req, res) => {
      res.status(200).json(await services.frames.remove(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  router
    .route('/frames/:id')
    .put(
      requireAdmin,
      requireSuper,
      validate({ params: frameIdParam, body: frameReplaceBody }),
      async (req, res) => {
        res
          .status(200)
          .json(await services.frames.replace(req.admin, req.valid.params.id, req.valid.body));
      },
    )
    .all(methodNotAllowed);

  router
    .route('/scan')
    .post(requireAdmin, validate({ body: scanBody }), async (req, res) => {
      res.status(200).json(await services.scan.handle(req.admin, req.valid.body));
    })
    .all(methodNotAllowed);

  return router;
}
