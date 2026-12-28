/**
 * frontend/src/content/landing.js
 *
 * ALL static copy for the public landing page lives here.
 * Active event name, date, venue, and branches on the registration form come
 * dynamically from the database (/api/public/config).
 */

export const landing = {
  eyebrow: 'College Cultural Fest',
  eventName: 'Goonj',
  tagline: 'Around the World',
  subTagline: 'One night. Six countries. Infinite memories.',

  countries: [
    { name: 'Mexico', flag: '🇲🇽', color: '#6b8e23' },
    { name: 'Brazil', flag: '🇧🇷', color: '#1f7a33' },
    { name: 'Africa', flag: '🌍', color: '#b0641a' },
    { name: 'USA', flag: '🇺🇸', color: '#1c4e8a' },
    { name: 'Nepal', flag: '🇳🇵', color: '#a3231f' },
    { name: 'India', flag: '🇮🇳', color: '#c2820b' },
  ],

  timeline: [
    { time: '10:00 AM', label: 'Gates open' },
    { time: '10:30 AM', label: 'Welcome address & inauguration' },
    { time: '11:00 AM', label: '🇲🇽 Mexico zone — Folk dance & food stalls' },
    { time: '12:00 PM', label: '🇧🇷 Brazil zone — Samba showcase' },
    { time: '01:00 PM', label: 'Lunch break' },
    { time: '02:00 PM', label: '🌍 Africa zone — Drumming & craft exhibition' },
    { time: '03:00 PM', label: '🇺🇸 USA zone — Street art & music' },
    { time: '04:00 PM', label: '🇳🇵 Nepal zone — Mountain culture display' },
    { time: '05:00 PM', label: '🇮🇳 India zone — Classical & folk performances' },
    { time: '06:30 PM', label: 'Main stage — Cultural extravaganza finale' },
    { time: '08:00 PM', label: 'Prize distribution & vote of thanks' },
  ],

  venue: {
    name: 'College Auditorium & Ground',
    address: 'Main Campus, Near Main Gate',
    city: 'Mumbai',
    note: 'Entry by QR pass only. Gates close at 10:30 AM.',
  },

  /**
   * Drop image files into frontend/public/photos/ and list their filenames here.
   * Leave empty to show the "Photos coming soon" placeholder.
   */
  photos: [],
};
