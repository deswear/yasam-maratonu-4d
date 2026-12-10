'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

function runOynaLauncher(search, hash, options = {}) {
  const html = read('oyna.html');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'oyna.html must contain inline launcher script');

  const elements = new Map();
  const makeEl = (id) => ({
    id,
    textContent: '',
    className: '',
    attrs: {},
    children: [],
    listeners: {},
    classList: {
      classes: new Set(),
      toggle(c, force) {
        if (force === undefined) {
          if (this.classes.has(c)) this.classes.delete(c);
          else this.classes.add(c);
        } else if (force) this.classes.add(c);
        else this.classes.delete(c);
      },
      remove(c) { this.classes.delete(c); }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    replaceChildren(...nodes) { this.children = nodes; },
    getContext() { return {}; }
  });
  for (const id of [
    'playNow', 'toggleTimer', 'timerText', 'diagWebgl', 'diagCpu', 'diagAudio',
    'telIdb', 'telQuota', 'telCache', 'telLocal', 'refreshTelemetry',
    'clearCacheBtn', 'resetSaveBtn', 'saveResetConfirm', 'confirmResetSaveBtn',
    'cancelResetSaveBtn', 'resetStatus', 'countdown'
  ]) {
    elements.set(id, makeEl(id));
  }

  const store = new Map(Object.entries(options.storageSeed || {}));
  const localStorageMock = options.throwStorage
    ? {
        get length() { throw new Error('SecurityError'); },
        key() { throw new Error('SecurityError'); },
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
        removeItem() { throw new Error('SecurityError'); }
      }
    : {
        get length() { return store.size; },
        key: (i) => Array.from(store.keys())[i] ?? null,
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
      };

  let replacedUrl = null;
  const timers = [];
  const timeouts = new Map();
  let nextTimeoutId = 1;
  const launchCard = {
    classList: {
      classes: new Set(),
      add(c) { this.classes.add(c); },
      remove(c) { this.classes.delete(c); }
    }
  };
  const doc = {
    getElementById: (id) => elements.get(id) || null,
    querySelector: (sel) => (sel === '.launch-card' ? launchCard : null),
    createElement: (tag) => ({ tag, id: '', textContent: '', getContext: () => ({}) }),
    createTextNode: (text) => ({ type: 'text', textContent: text })
  };
  const win = {
    location: {
      href: 'https://example.github.io/yasam-maratonu-4d/oyna.html' + search + hash,
      search,
      hash,
      replace: (u) => { replacedUrl = u; }
    },
    addEventListener: () => {},
    matchMedia: () => ({ matches: false }),
    WebGL2RenderingContext: function () {},
    AudioContext: function () {},
    localStorage: localStorageMock,
    indexedDB: null,
    caches: null
  };
  const sandbox = {
    window: win,
    document: doc,
    navigator: { hardwareConcurrency: 8 },
    localStorage: localStorageMock,
    URL,
    URLSearchParams,
    setInterval: (fn) => { timers.push(fn); return timers.length; },
    clearInterval: () => {},
    setTimeout: (fn) => { const id = nextTimeoutId++; timeouts.set(id, fn); return id; },
    clearTimeout: (id) => { timeouts.delete(id); }
  };

  vm.runInNewContext(scriptMatch[1], sandbox, { filename: 'oyna.html' });
  return { elements, store, timers, timeouts, launchCard, getReplacedUrl: () => replacedUrl };
}

test('inline scripts in index.html and oyna.html are syntactically valid JS', () => {
  for (const name of ['index.html', 'oyna.html']) {
    const html = read(name);
    const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(matches.length >= 1, `expected inline <script> in ${name}`);
    matches.forEach((m, i) => {
      assert.doesNotThrow(() => new vm.Script(m[1], { filename: `${name}#script${i}` }));
    });
  }
});

test('index.html enforces Referrer-Policy and Godot-WASM-compatible CSP with intact GODOT_CONFIG', () => {
  const html = read('index.html');
  assert.match(html, /<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/i);
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/?>/i);
  assert.ok(cspMatch, 'index.html must include a CSP meta tag');
  const csp = cspMatch[1];
  assert.match(csp, /default-src\s+'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src[^;]*'sha256-[A-Za-z0-9+/]+=*'/);
  assert.match(csp, /'wasm-unsafe-eval'/);
  assert.match(csp, /worker-src\s+'self'\s+blob:/);
  assert.match(csp, /connect-src\s+'self'\s+blob:\s+data:/);
  assert.match(csp, /object-src\s+'none'/);
  assert.match(csp, /base-uri\s+'self'/);
  assert.match(csp, /form-action\s+'none'/);
  assert.match(html, /const GODOT_CONFIG = \{/);
  assert.match(html, /"index\.wasm":35376909/);
  assert.match(html, /"index\.pck":219648/);
});

test('oyna.html enforces Referrer-Policy, strict hash-based CSP, and contains zero unsafe HTML/eval sinks', () => {
  const html = read('oyna.html');
  assert.match(html, /<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/i);
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/?>/i);
  assert.ok(cspMatch, 'oyna.html must include a CSP meta tag');
  const csp = cspMatch[1];
  assert.match(csp, /default-src\s+'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src[^;]*'sha256-[A-Za-z0-9+/]+=*'/);
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.match(csp, /object-src\s+'none'/);
  assert.match(csp, /base-uri\s+'self'/);
  assert.match(csp, /form-action\s+'none'/);
  assert.doesNotMatch(html, /\son(?:click|load|error|change|input|submit|keydown|keyup|mouseover)=/i);

  const forbidden = /\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write\s*\(|\beval\s*\(|\bnew\s+Function\s*\(/;
  assert.doesNotMatch(html, forbidden, 'oyna.html must not use innerHTML or eval sinks');
});

test('oyna.html allowlists URL query parameters and rejects unsafe hashes', () => {
  const res = runOynaLauncher(
    '?profile=touch&stay=1&evil=<script>&redirect=https://evil.test&__proto__=polluted&lang=en',
    '#javascript:alert(1)'
  );
  assert.equal(res.elements.get('playNow').getAttribute('href'), './index.html?stay=1&lang=en');

  const res2 = runOynaLauncher('?profile=desktop&debug=1', '#hud/slot_2');
  assert.equal(res2.elements.get('playNow').getAttribute('href'), './index.html?debug=1#hud/slot_2');

  const res3 = runOynaLauncher('?profile=invalid', '#//evil.example');
  assert.equal(res3.elements.get('playNow').getAttribute('href'), './index.html');
});

test('oyna.html handles tampered or throwing localStorage gracefully', async () => {
  const tampered = runOynaLauncher('', '', {
    storageSeed: { ym4d_launch_profile: '<img src=x onerror=1>' }
  });
  assert.equal(tampered.elements.get('playNow').getAttribute('href'), './index.html');
  assert.equal(tampered.store.get('ym4d_launch_profile'), '<img src=x onerror=1>');

  const blocked = runOynaLauncher('?stay=1', '', { throwStorage: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(blocked.elements.get('playNow').getAttribute('href'), './index.html?stay=1');
  assert.equal(blocked.elements.get('telLocal').textContent, 'LocalStorage: Kapalı');
});

test('oyna.html countdown can be cancelled during fade-out and resumed cleanly, and reset removes only ym4d_ keys', async () => {
  const res = runOynaLauncher('', '', {
    storageSeed: { ym4d_launch_profile: 'touch', ym4d_extra: '1', unrelated_key: 'keep' }
  });

  // Tick 3 seconds to trigger 200ms fade-out launch timeout
  res.timers[0]();
  res.timers[0]();
  res.timers[0]();
  assert.equal(res.timeouts.size, 1);
  assert.equal(res.launchCard.classList.classes.has('is-leaving'), true);

  // Clicking pause during 200ms fade-out cancels navigation and removes .is-leaving
  res.elements.get('toggleTimer').listeners.click();
  assert.equal(res.timeouts.size, 0);
  assert.equal(res.launchCard.classList.classes.has('is-leaving'), false);
  assert.equal(res.getReplacedUrl(), null);

  // Resuming restarts countdown from 3 and completes navigation cleanly
  res.elements.get('toggleTimer').listeners.click();
  const children = res.elements.get('timerText').children;
  assert.equal(children.length, 3);
  assert.equal(children[1].tag, 'strong');
  assert.equal(children[1].id, 'countdown');
  assert.equal(children[1].textContent, '3');
  res.timers[0]();
  res.timers[0]();
  res.timers[0]();
  for (const fn of res.timeouts.values()) fn();
  assert.equal(res.getReplacedUrl(), './index.html');

  // Confirm save reset removes ym4d_ keys and keeps unrelated keys
  await res.elements.get('confirmResetSaveBtn').listeners.click();
  assert.equal(res.store.has('ym4d_extra'), false);
  assert.equal(res.store.has('ym4d_launch_profile'), false);
  assert.equal(res.store.get('unrelated_key'), 'keep');
});

test('oyna.html remembers a valid autolaunch preference and ignores corrupt values', () => {
  const corrupt = runOynaLauncher('', '', {
    storageSeed: { ym4d_autolaunch: '<img src=x onerror=alert(1)>' }
  });
  assert.doesNotMatch(corrupt.elements.get('toggleTimer').textContent, /Devam Ettir|Resume/);
  assert.equal(corrupt.store.get('ym4d_autolaunch'), '<img src=x onerror=alert(1)>');
  assert.doesNotMatch(corrupt.elements.get('timerText').textContent, /kapalı|<img|onerror/i);

  const off = runOynaLauncher('', '', { storageSeed: { ym4d_autolaunch: 'off' } });
  assert.match(off.elements.get('toggleTimer').textContent, /Devam Ettir|Resume/);
  assert.match(off.elements.get('timerText').textContent, /kapalı/i);

  off.elements.get('toggleTimer').listeners.click();
  assert.equal(off.store.get('ym4d_autolaunch'), 'on');
  assert.equal(off.elements.get('timerText').children[1].textContent, '3');
});

test('pre-compiled Godot WebAssembly/PCK/engine files remain untouched with exact SHA-256 digests', () => {
  const crypto = require('node:crypto');
  const expectedHashes = {
    'index.wasm': 'fe5cebc590758c10bc4469be5a591e28edbde5ec8f458f21baeb83db50d028b9',
    'index.pck': 'a6401a9255abae5d161d5be472cabe4decf729c0914ad12c589cdef70796b6a8',
    'index.js': '8b649683883a8be172e229a0479503d50cd5245ebf87aa71fda70bf720824075',
    'index.audio.worklet.js': '5b476a9c9ce642c0ee4256436d1bc31d9c38f868aca0f9a8e2a57c18d2dec2a3'
  };
  for (const [bin, expected] of Object.entries(expectedHashes)) {
    const full = path.join(ROOT, bin);
    assert.ok(fs.existsSync(full), `${bin} must exist`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    assert.equal(actual, expected, `Godot export file ${bin} SHA-256 digest must NEVER change`);
  }
  const unstaged = execFileSync('git', ['diff', '--name-only'], { cwd: ROOT, encoding: 'utf8' });
  const staged = execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: ROOT, encoding: 'utf8' });
  for (const bin of Object.keys(expectedHashes)) {
    assert.ok(!unstaged.split('\n').includes(bin), `Godot export file ${bin} must NEVER be modified`);
    assert.ok(!staged.split('\n').includes(bin), `Godot export file ${bin} must NEVER be staged`);
  }
});
