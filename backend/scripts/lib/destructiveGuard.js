/**
 * Guardrail for destructive / database-mutating test scripts (Task B.4).
 *
 * Rules:
 *   1. ALLOW_DESTRUCTIVE_TESTS must be strictly "yes".
 *   2. DEV_PROJECT_URL must ALWAYS be configured (never empty).
 *   3. If targetUrl is a non-local URL (such as a Supabase URL or a Vercel Production/Preview
 *      *.vercel.app URL), its origin MUST strictly equal DEV_PROJECT_URL's origin.
 *   4. Even when targetUrl is localhost / 127.0.0.1 / ::1, if SUPABASE_URL or TEST_SUPABASE_URL
 *      is present in the environment, its origin MUST strictly equal DEV_PROJECT_URL's origin
 *      so a local server pointed at PRODUCTION Supabase can never be hit by destructive tests.
 */
export function assertDestructiveAllowed({
  targetUrl,
  devUrl = process.env.DEV_PROJECT_URL,
  supabaseUrl = process.env.TEST_SUPABASE_URL || process.env.SUPABASE_URL,
} = {}) {
  if (process.env.ALLOW_DESTRUCTIVE_TESTS !== 'yes') {
    throw new Error(
      'Refusing to run destructive test without ALLOW_DESTRUCTIVE_TESTS=yes.',
    );
  }

  if (!targetUrl) {
    throw new Error('Target URL is required for destructive tests.');
  }

  if (!devUrl || !String(devUrl).trim()) {
    throw new Error(
      'Refusing to run destructive test: DEV_PROJECT_URL must be set to your DEV Supabase (or dev test) origin.',
    );
  }

  let parsedTarget;
  let parsedDev;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    throw new Error(`Invalid target URL for destructive test: ${targetUrl}`);
  }
  try {
    parsedDev = new URL(devUrl);
  } catch {
    throw new Error('Invalid DEV_PROJECT_URL configuration.');
  }

  const isLocalTarget =
    parsedTarget.hostname === 'localhost' ||
    parsedTarget.hostname === '127.0.0.1' ||
    parsedTarget.hostname === '::1';

  if (!isLocalTarget && parsedTarget.origin !== parsedDev.origin) {
    throw new Error(
      `Refusing to run destructive test: target ${parsedTarget.origin} does not match DEV_PROJECT_URL (${parsedDev.origin}). Preview and Production deployments are blocked.`,
    );
  }

  if (supabaseUrl && String(supabaseUrl).trim()) {
    let parsedSupa;
    try {
      parsedSupa = new URL(supabaseUrl);
    } catch {
      throw new Error('Invalid SUPABASE_URL / TEST_SUPABASE_URL in environment.');
    }
    if (parsedSupa.origin !== parsedDev.origin) {
      throw new Error(
        `Refusing to run destructive test: active Supabase origin (${parsedSupa.origin}) does not match DEV_PROJECT_URL (${parsedDev.origin}).`,
      );
    }
  }
}
