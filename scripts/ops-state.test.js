'use strict';

/**
 * The ops page's judgements, without a browser: how machines nest, what an entity filter lights,
 * and which ways in are weak.
 *   node scripts/ops-state.test.js
 *
 * The fixture is made up: the real inventory lives only in the private API.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '../app/scripts/ops-state.js'), 'utf8');
const ctx = { URL }; // the browser has URL; the bare vm does not
vm.createContext(ctx);
vm.runInContext(SRC.replace(/^export /gm, ''), ctx);
const { touches, protectionTone, weakAccess, healthOf, safeUrl } = ctx;
const quickLinks = (d, e) => JSON.parse(JSON.stringify(ctx.quickLinks(d, e)));
// Arrays made inside the vm have its prototypes; copy out so deepStrictEqual compares values.
const layout = (d) => JSON.parse(JSON.stringify(ctx.layout(d)));

let passed = 0;
const ok = (what) => { passed += 1; console.log('  pass  ' + what); };

const m = (id, over = {}) => ({ id, name: id, group: 'g1', kind: 'host', parent: null, role: 'r', live: { status: 'up' }, services: [], access: [], backups: [], ...over });
const DATA = {
  groups: [{ id: 'g1', name: 'One' }, { id: 'g2', name: 'Two' }, { id: 'empty', name: 'Empty' }],
  machines: [
    m('host'),
    m('guest-b', { parent: 'host', kind: 'lxc' }),
    m('guest-a', { parent: 'host', kind: 'vm' }),
    m('saas', { group: 'g2', kind: 'saas', services: [{ name: 'S', entity: 'blue', status: 'up' }] }),
    m('orphan', { group: 'g2', parent: 'missing' }),
    m('lost', { group: 'nowhere' }),
  ],
};

{
  const g = layout(DATA);
  assert.deepStrictEqual(g.map((x) => x.id), ['g1', 'g2', 'other'], 'empty groups drop; unknown groups collect at the end');
  assert.deepStrictEqual(g[0].machines.map((x) => x.id), ['host']);
  assert.deepStrictEqual(g[0].machines[0].children.map((x) => x.id), ['guest-b', 'guest-a'], 'guests keep inventory order');
  assert.deepStrictEqual(g[1].machines.map((x) => x.id), ['saas', 'orphan'], 'a missing parent shows the machine on its own');
  assert.deepStrictEqual(g[2].machines.map((x) => x.id), ['lost']);
  assert.deepStrictEqual(layout({}), []);
  ok('layout nests guests under their host and never drops a machine');
}

{
  const host = layout(DATA)[0].machines[0];
  assert.strictEqual(touches(host, null), true, 'no filter lights everything');
  assert.strictEqual(touches(DATA.machines[3], 'blue'), true);
  assert.strictEqual(touches(DATA.machines[3], 'red'), false);
  const withChild = { ...host, children: [{ ...DATA.machines[1], services: [{ entity: 'red' }] }] };
  assert.strictEqual(touches(withChild, 'red'), true, 'a host lights when one of its guests does');
  ok('touches: a machine lights for an entity it or its guests serve');
}

{
  assert.strictEqual(protectionTone('passphrase'), 'ok');
  assert.strictEqual(protectionTone('2fa'), 'ok');
  assert.strictEqual(protectionTone('tailnet'), 'ok');
  assert.strictEqual(protectionTone('none'), 'warn');
  assert.strictEqual(protectionTone('unknown'), 'warn');
  assert.strictEqual(protectionTone('strong'), 'warn', 'a word the page does not know is not a reassurance');
  assert.strictEqual(protectionTone(undefined), 'warn');
  assert.strictEqual(weakAccess(m('x', { access: [{ protection: 'none' }, { protection: '2fa' }, { protection: 'unknown' }] })), 2);
  assert.strictEqual(weakAccess(m('x', { access: undefined })), 0);
  ok('protectionTone: only passphrase, 2FA and tailnet-only read as covered');
}

{
  assert.strictEqual(healthOf(m('x', { live: { status: 'up' } })), 'ok');
  assert.strictEqual(healthOf(m('x', { live: { status: 'down' } })), 'bad');
  assert.strictEqual(healthOf(m('x', { live: { status: 'up' }, services: [{ status: 'down' }] })), 'bad', 'a down service makes its machine red');
  assert.strictEqual(healthOf(m('x', { live: { status: 'up', cpu: 95 } })), 'warn');
  assert.strictEqual(healthOf(m('x', { live: { status: 'up', mem: 85 } })), 'warn');
  assert.strictEqual(healthOf(m('x', { live: { status: 'unknown' } })), 'unknown');
  assert.strictEqual(healthOf(m('x', { live: undefined })), 'unknown');
  assert.strictEqual(healthOf(m('x', { live: { status: 'up' }, services: [{ status: 'pending' }] })), 'warn');
  assert.strictEqual(healthOf(m('x', { live: { status: 'paused' } })), 'paused', 'parked on purpose: neither red nor unknown');
  assert.strictEqual(healthOf(m('x', { live: { status: 'paused' }, services: [{ status: 'down' }] })), 'bad', 'a down monitor still wins');
  ok('healthOf: down anywhere is red, busy or pending is amber, no reading is unknown');
}

{
  assert.strictEqual(safeUrl('https://x.example/a?b=1'), 'https://x.example/a?b=1');
  assert.strictEqual(safeUrl('http://192.168.0.2/#/x'), 'http://192.168.0.2/#/x');
  for (const bad of ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', '//evil.example', '/relative', '', null, 42, ['https://x.example']]) {
    assert.strictEqual(safeUrl(bad), null, `refused: ${String(bad)}`);
  }
  ok('safeUrl lets through absolute http(s) links only');
}

{
  const d = {
    groups: [{ id: 'g1', name: 'One' }, { id: 'g2', name: 'Two' }],
    machines: [
      m('b', { group: 'g2', console: { name: 'Cloud', url: 'https://cloud.example/' }, services: [{ name: 'S2', entity: 'red', url: 'https://s2.example/', status: 'down' }] }),
      m('a', { console: { name: 'Cloud', url: 'https://cloud.example/' }, services: [{ name: 'S1', entity: 'blue', url: 'https://s1.example/', status: 'up' }, { name: 'Bare', entity: 'blue' }] }),
      m('a1', { parent: 'a', kind: 'lxc', services: [{ name: 'Child', entity: 'red', url: 'https://child.example/', status: null }] }),
      m('evil', { group: 'g2', console: { name: 'Evil', url: 'javascript:alert(1)' }, services: [{ name: 'E', entity: 'red', url: 'javascript:x' }] }),
    ],
  };
  const links = quickLinks(d, null);
  assert.deepStrictEqual(links.map((l) => l.name), ['Cloud', 'S1', 'Child', 'S2'], 'page order, a shared console once, unsafe links dropped');
  assert.deepStrictEqual(links[1], { name: 'S1', url: 'https://s1.example/', status: 'up', lit: true });
  assert.strictEqual(links[0].status, null, 'a console has no monitor');
  const red = quickLinks(d, 'red');
  assert.deepStrictEqual(red.map((l) => [l.name, l.lit]), [['Cloud', true], ['S1', false], ['Child', true], ['S2', true]], 'a filter dims, never hides');
  ok('quickLinks: consoles then services in page order, deduplicated, safe only, dimmed by entity');
}

console.log(`\nops-state: ${passed} passed`);
