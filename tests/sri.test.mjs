import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

function sri(algorithm, filename) {
  const digest = crypto.createHash(algorithm).update(fs.readFileSync(path.join(ROOT, filename))).digest('base64');
  return `${algorithm}-${digest}`;
}

test('index.js is self-hosted and pinned with a matching sha384 integrity hash', () => {
  const html = read('index.html');
  const expected = sri('sha384', 'index.js');
  const tags = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((m) => /\bsrc\s*=/i.test(m[1]));
  assert.equal(tags.length, 1, 'index.html should load exactly one external script');
  const attrs = tags[0][1];
  assert.match(attrs, /src="index\.js"/);
  assert.match(attrs, new RegExp(`integrity="${expected.replace(/[+/]/g, '\\$&')}"`));
  assert.doesNotMatch(attrs, /\bcrossorigin=/i);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=\s*["']https?:/i);
});

test('HTML pages do not load remote scripts or stylesheets or force CORS on same-origin assets', () => {
  for (const file of ['index.html', 'oyna.html']) {
    const html = read(file);
    assert.doesNotMatch(html, /<(?:script|link)\b[^>]+\b(?:src|href)\s*=\s*["']https?:/i, file);
    assert.doesNotMatch(html, /<link\b[^>]*href="shell\.css"[^>]*\bcrossorigin=/i, file);
  }
});
