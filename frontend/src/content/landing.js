/**
 * frontend/src/content/landing.js
 *
 * Neutral in-code fallback defaults for the public landing page.
 * Contains ZERO invented schedule items, demo venues, or sample copy.
 * Live content is managed via Admin Panel -> Homepage (/api/public/site).
 */

export const DEFAULT_SITE_CONTENT = {
  hero: {
    title: 'Goonj',
    subtitle: '',
    buttonLabel: 'Grab your pass',
  },
  event: {
    name: '',
    date: '',
    time: '',
    venue: '',
    address: '',
    mapUrl: '',
  },
  announcements: [],
  timeline: [],
  about: '',
  contact: {
    phone: '',
    email: '',
    instagramUrl: '',
  },
  footerText: '',
};

export const landing = DEFAULT_SITE_CONTENT;
