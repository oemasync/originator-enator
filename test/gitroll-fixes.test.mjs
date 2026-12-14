import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

process.env.USERPROFILE = process.env.USERPROFILE || 'C:\\Users\\test';

// ---------- helpers ----------

function loadCjs(rel, requireStub) {
  const code = read(rel);
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', 'process', 'console', code);
  fn(requireStub, mod, mod.exports, process, console);
  return mod.exports;
}

const fakeChild = () => ({
  stdout: { on() {}, pipe() {} },
  stderr: { on() {}, pipe() {} },
  pid: 4242,
  on() {},
});

function stripCommentLines(src) {
  return src
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');
}

// ---------- bugs ----------

test('index.html declares lang on <html> (BUG: wcag2-a)', () => {
  assert.match(read('assets/html/index.html'), /<html lang="en">/);
});

test('main.js has no bare expression statements and initializes globals (BUG: unused expression)', () => {
  const src = read('main.js');
  assert.doesNotMatch(src, /^\s*global\.(window|pause);\s*$/m);
  assert.match(src, /global\.window = undefined;/);
  assert.match(src, /global\.pause = false;/);
});

test('main.js electron-reload ignored regex is equivalent to the original (unnecessary escape removed)', () => {
  const src = read('main.js');
  const m = src.match(/ignored: (\/.+\/), argv/);
  assert.ok(m, 'ignored regex found');
  const current = eval(m[1]);
  const original = /db|[\\/\\\\]\./;
  const samples = ['db', 'x/db', '/.git', '\\.hidden', 'a/.b', 'a\\.b', 'normal', '/path/.hidden', '\\path\\.hidden'];
  for (const s of samples) {
    assert.equal(current.test(s), original.test(s), `sample ${JSON.stringify(s)}`);
  }
});

test('core.js process lookups return "Process not found." on failure (unused catch binding removed)', () => {
  const sent = [];
  globalThis.window = { webContents: { send: (ch, data) => sent.push([ch, data]) } };
  const requireStub = (id) => {
    if (id === 'child_process') {
      return {
        execSync: () => { throw new Error('not found'); },
        spawn: () => fakeChild(),
      };
    }
    if (id === '@mh-cbon/aghfabsowecwn') return { exec: () => fakeChild() };
    throw new Error('unexpected require ' + id);
  };
  const core = loadCjs('core.js', requireStub);
  // findProcessByPiD is not exported; its catch path is covered statically
  // (no catch binding) and via the same-pattern findProcessByName call here.
  assert.equal(core.findProcessByName('nope.exe'), 'Process not found.');
  assert.deepEqual(sent, [['ALERT_REQUEST', 'Process not found.']]);
  assert.deepEqual(core.findBySerial([{ Serial: 'A' }, { Serial: 'B' }], 'B'), [{ Serial: 'B' }]);
});

test('get.js getSO alerts and returns undefined when the workorder file is missing', () => {
  const sent = [];
  globalThis.window = { webContents: { send: (ch, data) => sent.push([ch, data]) } };
  const requireStub = (id) => {
    if (id === 'child_process') return { execSync: () => '' };
    if (id === 'fs') return { readFileSync: () => { throw new Error('ENOENT'); } };
    throw new Error('unexpected require ' + id);
  };
  const get = loadCjs('get.js', requireStub);
  assert.equal(get.getSO(), undefined);
  assert.deepEqual(sent, [['ALERT_REQUEST', 'No SO found.']]);
});

// ---------- first-party code smells ----------

test('first-party JS uses no var declarations outside comments', () => {
  for (const f of ['core.js', 'get.js', 'ipcR.js', 'renderer.js', 'scripts.js', 'main.js']) {
    assert.doesNotMatch(stripCommentLines(read(f)), /\bvar\b/, f);
  }
});

test('unused catch bindings and dead commented code are gone', () => {
  for (const f of ['core.js', 'get.js']) {
    assert.doesNotMatch(read(f), /catch\s*\(\s*(error|err)\s*\)/, f);
  }
  assert.doesNotMatch(read('core.js'), /isUsing/);
  assert.doesNotMatch(read('get.js'), /\bstages\b/);
});

test('ipcR CLEARQUEUE clears the shared stepList array in place (no implicit global assignment)', () => {
  const src = read('ipcR.js');
  assert.doesNotMatch(src, /^\s+stepList = \[\]/m);
  assert.match(src, /stepList\.length = 0/);

  const handlers = {};
  const shared = [1, 2, 3];
  const sandbox = {
    console,
    stepList: shared,
    ipc: { on: (ch, fn) => { handlers[ch] = fn; }, send() {} },
    document: {
      getElementById: () => ({ style: {}, innerHTML: '' }),
      createElement: () => ({}),
      getElementsByClassName: () => [],
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(read('ipcR.js'), sandbox);
  handlers.CLEARQUEUE_REQUEST();
  assert.equal(sandbox.stepList, shared, 'same array reference (renderer.js observes the clear)');
  assert.equal(shared.length, 0);
});

test('renderer stageCheck iterates the stage items with for-of and toggles checked state', () => {
  const items = [
    { id: 'box-1', checked: false },
    { id: 'box-2', checked: false },
  ];
  const stageTitle = { checked: true };
  const sandbox = {
    console,
    process,
    require: (id) => {
      if (id === 'electron') return { ipcRenderer: { send() {} } };
      if (id === 'fs') return { writeFileSync() {} };
      throw new Error('unexpected require ' + id);
    },
    document: {
      addEventListener() {},
      getElementById: (id) => (id === 'stage-1-title' ? stageTitle : { checked: false }),
      getElementsByClassName: () => items,
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(read('renderer.js'), sandbox);
  assert.equal(typeof sandbox.stageCheck, 'function');
  sandbox.stageCheck('stage-1-title');
  assert.deepEqual(items.map((i) => i.checked), [true, true]);
  stageTitle.checked = false;
  sandbox.stageCheck('stage-1-title');
  assert.deepEqual(items.map((i) => i.checked), [false, false]);
});

test('scripts resetPC filters by serial with the opposite operator and progressReset notifies per step', () => {
  const src = read('scripts.js');
  assert.match(src, /indexOf\(serial\) === -1/);
  assert.doesNotMatch(src, /!\(Object\.values\(bearing\)\.indexOf\(serial\) > -1\)/);

  const sent = [];
  globalThis.window = { webContents: { send: (ch, data) => sent.push([ch, data]) } };
  const bearings = [{ Serial: 'SER1', 1: true }, { Serial: 'OTHER' }];
  let written = null;
  const requireStub = (id) => {
    if (id === 'child_process') return { execSync: () => {} };
    if (id === './core') return { pShellExec() {}, cmdShellExec() {}, findBySerial: () => [] };
    if (id === './set') return {};
    if (id === './get') return { getRecoveryDrive: () => null, getSerialNumber: () => 'SER1', getItemsToPin: () => [] };
    if (id === 'fs') {
      return {
        readFileSync: (p) => (String(p).includes('steps.json') ? JSON.stringify({ 1: {}, 2: {} }) : JSON.stringify(bearings)),
        writeFileSync: (p, data) => { written = data; },
      };
    }
    throw new Error('unexpected require ' + id);
  };
  const scripts = loadCjs('scripts.js', requireStub);
  scripts.resetPC();
  assert.deepEqual(JSON.parse(written), [{ Serial: 'OTHER' }]);
  assert.deepEqual(sent, [['CHECK_RESET', '1'], ['CHECK_RESET', '2']]);
});

test('all first-party JS files still parse', () => {
  for (const f of ['core.js', 'get.js', 'ipcR.js', 'ipcM.js', 'renderer.js', 'scripts.js', 'main.js', 'set.js']) {
    assert.doesNotThrow(() => new vm.Script(read(f)), f);
  }
});

// ---------- vendored Bootstrap smells ----------

test('bootstrap.esm.js: no var Data, no deprecated initEvent, optional chains and for-of applied', () => {
  const src = read('assets/dependencies/js/bootstrap.esm.js');
  assert.doesNotMatch(src, /\bvar Data\b/);
  assert.match(src, /const Data = \{/);
  assert.doesNotMatch(src, /initEvent/);
  assert.match(src, /new Event\(typeEvent, \{/);
  assert.match(src, /events\?\.\[typeEvent\]/);
  assert.match(src, /this\._config\?\.\interval/);
  assert.match(src, /for \(const indicator of indicators\)/);
  assert.match(src, /context\._config\.delay\?\.show/);
  assert.match(src, /hideEvent\?\.defaultPrevented/);
});

test('bootstrap.esm.js: identical _getOffset implementations deduplicated into resolveOffset', () => {
  const src = read('assets/dependencies/js/bootstrap.esm.js');
  assert.equal(src.split("return offset.split(',').map").length - 1, 1);
  assert.equal(src.split('return resolveOffset(this._config.offset, this._element);').length - 1, 2);
  assert.match(src, /const resolveOffset = \(offset, element\) =>/);
});

test('bootstrap.esm.js: Dropdown.clearMenus complexity extracted to _hideToggleIfNeeded', () => {
  const src = read('assets/dependencies/js/bootstrap.esm.js');
  assert.match(src, /static clearMenus\(event\) \{/);
  assert.match(src, /Dropdown\._hideToggleIfNeeded\(toggles\[i\], event\);/);
  assert.match(src, /static _hideToggleIfNeeded\(toggle, event\) \{/);
});

test('bootstrap CSS: duplicate selectors merged, rtl:raw commented code unwrapped to a live rule', () => {
  for (const f of ['assets/dependencies/css/bootstrap.css', 'assets/dependencies/css/bootstrap.rtl.css']) {
    const src = read(f);
    for (const sel of ['.dropend .dropdown-toggle::after {', '.dropstart .dropdown-toggle::after {', '.dropstart .dropdown-toggle::before {']) {
      assert.equal(src.split(sel).length - 1, 1, `${f} ${sel}`);
    }
    assert.doesNotMatch(src, /rtl:raw/);
    assert.match(src, /\[type="tel"\],\n\[type="url"\],/);
    const firstPageLink = src.indexOf('.page-link {');
    const padding = src.indexOf('padding: 0.375rem 0.75rem;', firstPageLink);
    const hover = src.indexOf('.page-link:hover', firstPageLink);
    assert.ok(padding > firstPageLink && padding < hover, `${f}: padding merged into first .page-link block`);
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, `${f} braces balanced`);
  }
  const reboot = read('assets/dependencies/css/bootstrap-reboot.css');
  assert.doesNotMatch(reboot, /rtl:raw/);
  assert.match(reboot, /\[type="tel"\],\n\[type="url"\],/);
});
