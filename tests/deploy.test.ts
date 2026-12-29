import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CSP, CSP_HEADER } from '../csp';

describe('deployment files', () => {
  it.each(['public/_headers', 'vercel.json', 'deploy/security-headers.conf'])(
    '%s carries the same policy as csp.ts',
    (path) => {
      expect(readFileSync(path, 'utf8')).toContain(CSP_HEADER);
    },
  );

  it('never allows inline or evaluated code', () => {
    expect(CSP).not.toMatch(/unsafe/);
  });
});
