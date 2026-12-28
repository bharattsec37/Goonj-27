export function assertDestructiveAllowed({ targetUrl, devUrl = process.env.DEV_PROJECT_URL }) {
  if (process.env.ALLOW_DESTRUCTIVE_TESTS !== 'yes') {
    throw new Error(
      'Refusing to run destructive test without ALLOW_DESTRUCTIVE_TESTS=yes.',
    );
  }

  if (!targetUrl) {
    throw new Error('Target URL is required for destructive tests.');
  }

  const parsed = new URL(targetUrl);
  const isLocal =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';

  if (isLocal) return;

  if (!devUrl) {
    throw new Error(
      `Refusing to run destructive test against non-local host (${parsed.origin}) without DEV_PROJECT_URL set to match.`,
    );
  }

  const expected = new URL(devUrl);
  if (parsed.origin !== expected.origin) {
    throw new Error(
      `Refusing to run destructive test: target ${parsed.origin} does not match DEV_PROJECT_URL (${expected.origin}).`,
    );
  }
}
