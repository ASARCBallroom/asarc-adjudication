// Run with: node --test tests/engine.test.js
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine.js');

const J5 = ['A', 'B', 'C', 'D', 'E'];
const card = (tbl, d = 'Waltz') => { const m = {}; J5.forEach((j, i) => { m[j] = { [d]: {} }; for (const b in tbl) m[j][d][b] = tbl[b][i]; }); return m; };

test('lowest total of judges\' places wins', () => {
  const r = E.final([10, 20, 30], J5, ['Waltz'], card({ 10: [1, 1, 2, 1, 1], 20: [2, 2, 1, 3, 2], 30: [3, 3, 3, 2, 3] }));
  assert.deepStrictEqual(r.rows.map(x => [x.bib, x.place, x.total]), [[10, 1, 6], [20, 2, 10], [30, 3, 14]]);
  assert.strictEqual(r.notes.length, 0);
});

test('tie on total goes to skating: greater majority wins', () => {
  // #10 and #20 both total 11. For 2nd place, #20 has 4 judges at 2nd or better, #10 has 3.
  const r = E.final([10, 20, 30, 40], J5, ['Waltz'], card({ 10: [1, 1, 1, 4, 4], 20: [3, 2, 2, 2, 2], 30: [2, 3, 3, 1, 1], 40: [4, 4, 4, 3, 3] }));
  assert.deepStrictEqual(r.rows.map(x => [x.bib, x.place]), [[30, 1], [20, 2], [10, 3], [40, 4]]);
  assert.ok(r.rows.find(x => x.bib === 20).skated);
});

test('skating that cannot separate leaves the tied place standing', () => {
  const r = E.final([10, 20], ['A', 'B'], ['Waltz'], { A: { Waltz: { 10: 1, 20: 2 } }, B: { Waltz: { 10: 2, 20: 1 } } });
  assert.deepStrictEqual(r.rows.map(x => [x.bib, x.place, x.tied]), [[10, 1, true], [20, 1, true]]);
});

test('multi-dance: each dance placed separately, then placings added', () => {
  const J = ['A', 'B', 'C'];
  const m = { A: { W: { 1: 1, 2: 2, 3: 3 }, T: { 1: 1, 2: 3, 3: 2 } }, B: { W: { 1: 1, 2: 2, 3: 3 }, T: { 1: 2, 2: 3, 3: 1 } }, C: { W: { 1: 2, 2: 1, 3: 3 }, T: { 1: 1, 2: 2, 3: 3 } } };
  const r = E.multi([1, 2, 3], J, ['W', 'T'], m);
  // Waltz: #1 1st (4), #2 2nd (5), #3 3rd (9). Tango: #1 1st (4), #3 2nd (6), #2 3rd (8).
  // #2 and #3 tie on 5. Rule 10 can't split them (one dance each at 2nd), Rule 11 can:
  // #2 has 4 of 6 marks at 2nd or better, #3 has 2.
  assert.deepStrictEqual(r.rows.map(x => [x.bib, x.place, x.total]), [[1, 1, 2], [2, 2, 5], [3, 3, 5]]);
  assert.deepStrictEqual(r.rows[0].perDance, { W: 1, T: 1 });
});

test('multi-dance tie: Rule 10 then Rule 11, else tied place stands', () => {
  const J = ['A', 'B', 'C'];
  const m = { A: { W: { 1: 1, 2: 2, 3: 3 }, T: { 1: 2, 2: 1, 3: 3 } }, B: { W: { 1: 1, 2: 2, 3: 3 }, T: { 1: 2, 2: 1, 3: 3 } }, C: { W: { 1: 2, 2: 1, 3: 3 }, T: { 1: 1, 2: 2, 3: 3 } } };
  const r = E.multi([1, 2, 3], J, ['W', 'T'], m);
  assert.deepStrictEqual(r.rows.map(x => [x.bib, x.place, x.tied]), [[1, 1, true], [2, 1, true], [3, 3, false]]);
});

test('recalls: top tallies go through and a tie at the cut-off is flagged', () => {
  const r = E.recall([1, 2, 3, 4, 5], J5, ['W'], { A: { W: { 1: 1, 2: 1, 3: 1 } }, B: { W: { 1: 1, 2: 1, 4: 1 } }, C: { W: { 1: 1, 3: 1, 4: 1 } } }, 2);
  assert.deepStrictEqual(r.recalled, [1, 2]);
  assert.deepStrictEqual(r.tie, { value: 2, lower: 1, upper: 4 });
});
