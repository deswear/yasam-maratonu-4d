import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

test('shared stylesheet is self-hosted, hashed, and keeps touch gestures on the canvas', () => {
  const css = fs.readFileSync(path.join(ROOT, 'shell.css'));
  const integrity = 'sha384-' + crypto.createHash('sha384').update(css).digest('base64');
  const cssText = css.toString('utf8');
  assert.match(cssText, /body\.game-shell\s+#canvas\s*\{[^}]*touch-action:\s*none/s);
  assert.match(cssText, /prefers-reduced-motion/);

  for (const file of ['index.html', 'oyna.html']) {
    const html = read(file);
    assert.match(html, new RegExp(`href="shell\\.css" integrity="${integrity.replace(/[+/]/g, '\\$&')}"`));
    const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)[1];
    assert.match(csp, /style-src\s+'self'/);
    assert.doesNotMatch(csp, /style-src[^;]*'unsafe-inline'/);
    assert.match(html, /rel="icon"[^>]*href="index\.icon\.png"/);
    assert.match(html, /property="og:image"/);
    assert.match(html, /name="description"/);
    assert.doesNotMatch(html, /\.(?:innerHTML|outerHTML)\s*=/);
  }
});

test('launch page leads with play and describes the real controls', () => {
  const html = read('oyna.html');
  assert.ok(html.indexOf('id="playNow"') < html.indexOf('id="telemetryPanel"'));
  assert.match(html, /<kbd>WASD<\/kbd>/);
  assert.match(html, /<kbd>F5<\/kbd>/);
  assert.match(html, /<kbd>H<\/kbd>/);
  assert.doesNotMatch(html, /şerit|phase shift|Duraklatma menüsü/i);
  assert.match(html, /id="countRing"/);
  assert.match(html, /ym4d_autolaunch/);
});

test('game page shows a text loading label instead of the engine splash image', () => {
  const html = read('index.html');
  assert.match(html, /id="status-label"/);
  assert.match(html, /Yükleniyor \/ Loading/);
  assert.doesNotMatch(html, /index\.png/);
  assert.match(html, /installAudioUnlock/);
  assert.match(html, /class="game-shell"/);
});
