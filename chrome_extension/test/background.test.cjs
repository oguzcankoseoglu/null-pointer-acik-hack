const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const manifest = require('../manifest.json');

function worker() {
  const events = {};
  const hook = (name) => ({
    addListener(fn) {
      events[name] = fn;
    },
  });
  const menus = [];
  const tab = { active: true, id: 45, windowId: 7 };
  const sender = { id: 'my-extension', url: 'chrome-extension://my-extension/popup.html' };
  const ctx = vm.createContext({
    AbortSignal,
    Response,
    setTimeout: () => {},
    fetch: async () => {
      throw new Error('Offline');
    },
    chrome: {
      tabs: { query: async () => [tab] },
      action: { openPopup: async () => {} },
      scripting: { executeScript: async ({ func }) => [{ result: func() }] },
      runtime: {
        id: sender.id,
        getURL: (page) => 'chrome-extension://my-extension/' + page,
        onInstalled: hook('install'),
        onMessage: hook('message'),
        getManifest: () => manifest,
      },
      commands: { onCommand: hook('command') },
      contextMenus: {
        removeAll: (done) => done(),
        create: (menu) => menus.push(menu),
        onClicked: hook('menu'),
      },
    },
    document: { activeElement: null },
    getComputedStyle: () => ({ webkitTextSecurity: 'none' }),
  });
  vm.runInContext(fs.readFileSync(require.resolve('../background.js'), 'utf8'), ctx);
  const send = (msg) => new Promise((resolve) => events.message(msg, sender, resolve));
  return { ctx, events, menus, tab, send };
}

test('the extension has only active tab, scripting, menus, and the loopback host', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*']);
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'contextMenus', 'scripting']);
  assert.equal(manifest.content_scripts, undefined);
  const { events, menus } = worker();
  events.install();
  assert.deepEqual(
    menus.map((m) => m.id),
    Object.keys(manifest.commands),
  );
});

test('one-shot command and menu intents read only the selection, never an entire input', async () => {
  const { ctx, events, tab, send } = worker();
  const field = (ctx.document.activeElement = {
    tagName: 'INPUT',
    type: 'text',
    selectionStart: 4,
    selectionEnd: 8,
    value: 'bir şiir yaz',
    matches: (selector) => selector === 'input, textarea',
    getAttribute: () => '',
  });
  await events.command('get_suggestion', tab);
  const info = await send({ type: 'prepare' });
  assert.equal(info.mode, 'suggest');
  assert.equal(info.text, 'şiir');
  field.selectionEnd = 4;
  assert.equal((await send({ type: 'prepare' })).text, undefined);
  await events.menu({ menuItemId: 'get_paraphrase', frameId: 2 }, tab);
  assert.equal((await send({ type: 'prepare' })).mode, 'paraphrase');
  assert.equal((await send({ type: 'prepare' })).mode, undefined);
});

test('password, OTP, and masked fields are rejected before reading their values', () => {
  const { ctx } = worker();
  const field = (ctx.document.activeElement = {
    tagName: 'INPUT',
    type: 'password',
    matches: () => false,
    getAttribute: () => '',
    get value() {
      throw new Error('Sensitive field accessed');
    },
  });
  assert.equal(ctx.readSelection().blocked, true);
  field.type = 'text';
  field.getAttribute = () => 'one-time-code';
  assert.equal(ctx.readSelection().blocked, true);
  field.getAttribute = () => '';
  ctx.getComputedStyle = () => ({ webkitTextSecurity: 'disc' });
  assert.equal(ctx.readSelection().blocked, true);
});

test('only trusted popup requests with a valid operation, length, and quote consent reach fetch', async () => {
  const { ctx, send, events } = worker();
  const urls = [];
  ctx.fetch = async (url, opts) => {
    urls.push(url);
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.method, 'POST');
    assert.deepEqual(JSON.parse(opts.body), { text: 'şair' });
    return Response.json({
      prediction: 'şiir yazar',
      suggestions: ['şiir', 'diyor', 'yazar', 'bir'],
      paraphrase: 'Şair',
    });
  };
  const query = { type: 'run', mode: 'paraphrase', text: 'şair' };
  assert.equal(
    events.message(query, { id: 'stranger' }, () => {}),
    undefined,
  );
  for (const arg of [
    query,
    { ...query, confirmed: true, text: 'x'.repeat(301) },
    { ...query, mode: '//example.org' },
    { ...query, mode: 'suggest', text: 'a'.repeat(10001) },
  ]) {
    assert.ok((await send(arg)).error);
  }
  assert.equal(urls.length, 0);
  assert.equal((await send({ ...query, confirmed: true })).output, 'Şair');
  assert.equal((await send({ ...query, mode: 'suggest' })).words.length, 3);
  assert.deepEqual(urls, ['http://127.0.0.1:5000/paraphrase', 'http://127.0.0.1:5000/suggest']);
});

test('offline and unsuccessful responses both produce usable errors', async () => {
  const { send, ctx } = worker();
  const query = { type: 'run', mode: 'summary', text: 'Merhaba' };
  assert.match((await send(query)).error, /127\.0\.0\.1:5000/);
  ctx.fetch = async () => Response.json({ error: 'Geçersiz metin' }, { status: 400 });
  assert.equal((await send(query)).error, 'Geçerli bir metin girin.');
});
