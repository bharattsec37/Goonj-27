import { createTtlCache } from '../lib/ttlCache.js';
import { createAuthService } from './authService.js';
import { createBranchRollService } from './branchRollService.js';
import { createEventService } from './eventService.js';
import { createFrameService } from './frameService.js';
import { createGalleryService } from './galleryService.js';
import { createPublicService } from './publicService.js';
import { createQrService } from './qrService.js';
import { createScanService } from './scanService.js';
import { createSiteContentService } from './siteContentService.js';
import { createStudentsService } from './studentsService.js';

export function createServices({ repositories, env }) {
  const publicCache = createTtlCache();

  return {
    auth: createAuthService({ repositories, env }),
    public: createPublicService({ repositories, env, publicCache }),
    students: createStudentsService({ repositories }),
    branchRolls: createBranchRollService({ repositories }),
    qr: createQrService({ repositories }),
    event: createEventService({ repositories, publicCache }),
    gallery: createGalleryService({ repositories, publicCache }),
    frames: createFrameService({ repositories, publicCache }),
    site: createSiteContentService({ repositories, publicCache }),
    scan: createScanService({ repositories }),
    logs: {
      async list({ page, limit, q }) {
        const from = (page - 1) * limit;
        const to = from + limit - 1;
        const { rows, total } = await repositories.audit.page({ q, from, to });
        return { ok: true, rows, total, page, limit };
      },
    },
  };
}
