'use strict';

/**
 * app/scripts/f1.js with no race left in the season, without a browser: the home card stays on
 * screen at the height it was holding and says so. Removing it moved every card below after
 * first paint, which failed the smoke run (0.247 on a phone, 2026-12-17) once the season ended.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app/scripts/f1.js'), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^profile\.then[\s\S]*$/m, '');

const node = (extra) => Object.assign({
  textContent: '', children: [], style: {}, dataset: {}, attrs: {},
  removeAttribute(k) { delete this.attrs[k]; },
  appendChild(c) { this.children.push(c); },
}, extra);

const nodes = {
  f1: node({ dataset: { card: 'loading' } }),
  f1Sessions: node({ offsetHeight: 170, attrs: { 'aria-busy': 'true' } }),
  f1Name: node(), f1Where: node(), f1Countdown: node(),
};
const remembered = {};
const ctx = {
  document: { getElementById: (id) => nodes[id], createElement: () => node() },
  remember: (id, n) => { remembered[id] = n; },
};
vm.runInNewContext(SRC + '\nseasonOver();', ctx);

assert.strictEqual(nodes.f1.dataset.card, 'ready', 'no race left keeps the card');
assert.strictEqual(nodes.f1Sessions.style.minHeight, '170px', 'the list keeps its reserved height');
assert.strictEqual(nodes.f1Sessions.attrs['aria-busy'], undefined, 'the list is no longer busy');
assert.strictEqual(nodes.f1Name.textContent, 'Season over');
assert.ok(nodes.f1Countdown.textContent.length > 0, 'the card says what happens next');
assert.strictEqual(remembered.f1Sessions, 0, 'the next visit reserves no session rows');

console.log('f1-season-over: ok');
