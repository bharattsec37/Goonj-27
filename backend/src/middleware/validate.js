import { invalid } from '../lib/errors.js';

function firstMessage(error) {
  const issue = error.issues[0];
  if (issue.code === 'invalid_union') {
    const best = [...issue.unionErrors].sort((a, b) => a.issues.length - b.issues.length)[0];
    return firstMessage(best);
  }
  return issue.message;
}

/**
 * validate({ body, query, params }) parses the request with zod and stores the result in req.valid.
 * Handlers read req.valid.body / req.valid.query / req.valid.params and never touch raw input.
 */
export function validate({ body, query, params } = {}) {
  return (req, res, next) => {
    const valid = {};
    for (const [key, schema] of [
      ['params', params],
      ['query', query],
      ['body', body],
    ]) {
      if (!schema) continue;
      const result = schema.safeParse(req[key] ?? {});
      if (!result.success) return next(invalid(firstMessage(result.error)));
      valid[key] = result.data;
    }
    req.valid = valid;
    next();
  };
}
