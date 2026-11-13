import assert from 'node:assert/strict';
import { load } from './load.mjs';
// Sharp Wits (public/js/sharpwits.js) outside the browser: the seeded puzzles, the replay of both
// runs (who wins, and when it's decided), and its rows in the table stats.
const S = load(['rps.js', 'hues.js', 'sharpwits.js', 'stats.js'],
  ['swState', 'swSetup', 'swSpot', 'swCopy', 'swInks', 'swHunt', 'swShade', 'swPairs', 'swWays', 'swFlash', 'SW_SYMBOLS', 'swLine', 'SW_GAMES', 'SW_LOOKALIKES', 'SW_FLIPS', 'swCopyLen', 'swPick', 'SW_PENALTY', 'tableStats'],
  { matchMedia: () => ({ matches: false }), GAMES: { sw: {} } });
let n = 0;
const test = (title, fn) => { fn(); console.log('  ok ' + title); n++; };

const HOST_STARTS = { r1: { host: 'rock', guest: 'scissors' }, r2: { host: 'paper', guest: 'rock' } };
const match = (g, extra = {}) => ({ id: 'm1', game: 'sw', seed: 'seed-1', rps: HOST_STARTS, sw: { by: 'host', g }, laps: {}, ...extra });
// add a seat's laps in order: numbers are progress steps at that ms, objects are taken as they are
function laps(m, seat, ...entries) {
  const letter = seat[0];
  let i = Object.keys(m.laps).filter((k) => k[0] === letter).length, step = Object.values(m.laps).filter((e, k) => Object.keys(m.laps)[k][0] === letter && e.n).length;
  for (const e of entries) m.laps[letter + String(i++).padStart(3, '0')] = typeof e === 'number' ? { n: ++step, ms: e, x: 0 } : e;
  return m;
}
const steps = (count, every = 1000) => Array.from({ length: count }, (_, i) => (i + 1) * every);
const win = (m) => S.swState(m).winner;

test('setup: only the RPS winner, only the four games', () => {
  assert.deepEqual({ ...S.swSetup(match('hunt')) }, { by: 'host', g: 'hunt', to: 25 });
  assert.equal(S.swSetup(match('hunt', { sw: { by: 'guest', g: 'hunt' } })), null, 'the loser can’t pick');
  assert.equal(S.swSetup(match('chess')), null);
  assert.equal(S.swSetup(match('spot', { rps: {} })), null, 'nobody has won RPS yet');
  assert.deepEqual(Object.keys(S.SW_GAMES), ['spot', 'copy', 'ink', 'hunt', 'shade', 'pairs', 'way', 'flash']);
  assert.equal(S.swSetup(match('flash')).to, 8);
  assert.equal(S.swState(match('spot', { sw: null })).winner, null);
});

test('Spot the Difference: same pictures on both phones, more emoji each time, two changes in the last four', () => {
  const m = match('spot');
  assert.deepEqual(S.swSpot(m, 3), S.swSpot({ ...m }, 3), 'the seed decides it');
  assert.notDeepEqual(S.swSpot(m, 3), S.swSpot({ ...m, seed: 'other' }, 3));
  for (let seed = 0; seed < 30; seed++) for (let i = 0; i < 10; i++) {
    const p = S.swSpot({ seed: 's' + seed }, i);
    assert.equal(p.count, 7 + i); assert.equal(p.items.length, p.count);
    assert.equal(p.diffs.length, i >= 6 ? 2 : 1);
    assert.notEqual(p.diffs[0].at, p.diffs[1]?.at);
    for (const it of p.items) {
      assert.ok(it.x >= 10 && it.x <= 140 && it.y >= 10 && it.y <= 90, 'inside the picture');
      assert.ok(S.SW_LOOKALIKES[it.g].includes(it.e));
    }
    for (let a = 0; a < p.items.length; a++) for (let b = a + 1; b < p.items.length; b++) assert.ok(Math.hypot(p.items[a].x - p.items[b].x, p.items[a].y - p.items[b].y) >= 12, 'no two on top of each other');
    for (const d of p.diffs) {
      const it = p.items[d.at];
      assert.ok(d.panel === 0 || d.panel === 1);
      const kinds = ['e', 'flip', 's', 'r'].filter((k) => d[k] !== undefined);
      assert.equal(kinds.length, 1, 'one change each');
      if (d.e) { assert.notEqual(d.e, it.e); assert.ok(S.SW_LOOKALIKES[it.g].includes(d.e), 'swapped for a look-alike'); }
      if (d.flip) assert.ok(S.SW_FLIPS.has(it.e), 'only things that face a way are mirrored');
      if (d.s) assert.ok(Math.abs(d.s - it.s) > 0.25);
      if (d.r !== undefined) assert.equal(Math.abs(d.r - it.r), 80);
    }
  }
  const kinds = new Set();
  for (let seed = 0; seed < 60; seed++) for (const d of S.swSpot({ seed: 'k' + seed }, 0).diffs) kinds.add(['e', 'flip', 's', 'r'].find((k) => d[k] !== undefined));
  assert.deepEqual([...kinds].sort(), ['e', 'flip', 'r', 's'], 'all four kinds of change turn up');
});

test('Follow the Dots: seven dots apart from each other, ten in the sequence, never three the same', () => {
  for (let seed = 0; seed < 100; seed++) {
    const { dots, seq } = S.swCopy({ seed: 'c' + seed });
    assert.equal(dots.length, 7); assert.equal(seq.length, S.swCopyLen(8)); assert.equal(S.swCopyLen(1), 3);
    for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) assert.ok(Math.hypot(dots[a].x - dots[b].x, dots[a].y - dots[b].y) >= 20, 'dots don’t touch');
    assert.ok(dots.every((d) => d.x >= 12 && d.x <= 88 && d.y >= 12 && d.y <= 88));
    assert.ok(seq.every((k) => Number.isInteger(k) && k >= 0 && k < 7));
    for (let i = 2; i < seq.length; i++) assert.ok(!(seq[i] === seq[i - 1] && seq[i] === seq[i - 2]));
  }
  assert.deepEqual(S.swCopy({ seed: 'x' }), S.swCopy({ seed: 'x' }));
});

test('True Colours: twenty cards, mostly at odds with their word, never the same card twice running', () => {
  let same = 0, total = 0;
  for (let seed = 0; seed < 100; seed++) {
    const { cards, order } = S.swInks({ seed: 'i' + seed });
    assert.equal(cards.length, 20);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3]);
    cards.forEach((c, i) => {
      assert.ok(c.word >= 0 && c.word < 4 && c.ink >= 0 && c.ink < 4);
      if (i) assert.ok(!(c.word === cards[i - 1].word && c.ink === cards[i - 1].ink));
      same += c.word === c.ink; total++;
    });
  }
  assert.ok(same / total > 0.15 && same / total < 0.35, `about a quarter agree (${same / total})`);
});

test('Number Hunt: 1 to 25, each once', () => {
  const cells = S.swHunt({ seed: 'h' });
  assert.deepEqual([...cells.map((c) => c.n)].sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i + 1));
  assert.notDeepEqual(cells.map((c) => c.n), S.swHunt({ seed: 'h2' }).map((c) => c.n));
});

test('Odd Shade: fifteen grids, bigger and closer in colour each time', () => {
  let last = Infinity;
  for (let i = 0; i < 15; i++) {
    const p = S.swShade({ seed: 'o' }, i);
    assert.ok(p.size >= 3 && p.size <= 6 && p.odd >= 0 && p.odd < p.size * p.size);
    assert.notEqual(p.base, p.shade);
    assert.ok(p.delta < last && p.delta >= 4.5, 'the difference shrinks'); last = p.delta;
    if (i) assert.ok(p.size >= S.swShade({ seed: 'o' }, i - 1).size, 'the grid never shrinks');
  }
  assert.equal(S.swShade({ seed: 'o' }, 14).size, 6);
  assert.deepEqual(S.swShade({ seed: 'o' }, 4), S.swShade({ seed: 'o' }, 4));
});

test('Pairs: eight symbols, each twice, with its own shape and colour', () => {
  const deck = S.swPairs({ seed: 'p' });
  assert.equal(deck.length, 16);
  for (let k = 0; k < 8; k++) assert.equal(deck.filter((x) => x === k).length, 2);
  assert.equal(new Set(S.SW_SYMBOLS).size, 8);
  assert.notDeepEqual([...deck], [...S.swPairs({ seed: 'p2' })]);
});

test('Which Way: twenty rows, both directions, mostly arrows that disagree', () => {
  const tally = { same: 0, other: 0, none: 0, l: 0, r: 0 };
  for (let seed = 0; seed < 50; seed++) {
    const rows = S.swWays({ seed: 'w' + seed });
    assert.equal(rows.length, 20);
    for (const r of rows) { tally[r.flank]++; tally[r.dir]++; assert.ok(Math.abs(r.dx) <= 12 && Math.abs(r.dy) <= 25); }
  }
  assert.ok(tally.other > tally.same && tally.same > tally.none && tally.none > 0);
  assert.ok(Math.abs(tally.l - tally.r) < 120, 'left and right about even');
});

test('Memory Grid: eight levels of 3 to 10 different squares', () => {
  const levels = S.swFlash({ seed: 'f' });
  assert.equal(levels.length, 8);
  levels.forEach((sq, i) => {
    assert.equal(sq.length, i + 3); assert.equal(new Set(sq).size, sq.length);
    assert.ok(sq.every((k) => Number.isInteger(k) && k >= 0 && k < 25));
  });
});

test('a race: both finish, the quicker on their own clock wins, whatever order the laps arrive in', () => {
  const m = match('hunt');
  laps(m, 'guest', ...steps(25, 900)); // guest: 22.5 s
  assert.equal(win(m), null, 'the host is still going and could be quicker');
  laps(m, 'host', ...steps(24, 900));
  assert.equal(win(m), null);
  laps(m, 'host', 22400); // 22.4 s on the host's own clock
  assert.equal(win(m), 'host');
  const st = S.swState(m);
  assert.equal(st.run.host.end, 'all'); assert.equal(st.run.host.ms, 22400); assert.equal(st.run.guest.ms, 22500);
  assert.equal(S.swLine(st.setup, st.run.host), 'all 25 in 22.40 s');
});

test('the slower phone concedes with out; dead heats and two blank runs are draws', () => {
  const m = match('spot');
  laps(m, 'host', ...steps(10, 3000));
  laps(m, 'guest', ...steps(7, 3000), { end: 'out', ms: 30000, x: 2 });
  assert.equal(win(m), 'host');
  assert.equal(S.swState(m).run.guest.x, 2);
  assert.equal(S.swLine(S.swState(m).setup, S.swState(m).run.guest), '7 of 10 when time ran out');
  const tie = match('ink');
  laps(tie, 'host', ...steps(20, 500)); laps(tie, 'guest', ...steps(20, 500));
  assert.equal(win(tie), 'draw');
  const blank = match('spot');
  laps(blank, 'host', { end: 'up', ms: 4000 }); laps(blank, 'guest', { end: 'up', ms: 9000 });
  assert.equal(win(blank), 'draw', 'neither spotted anything');
});

test('decided early: once one run is over, the other wins as soon as it is ahead', () => {
  const m = match('spot');
  laps(m, 'host', 2000, 5000, 9000, { end: 'up', ms: 12000 }); // 3 spotted by 9 s, then gave up
  laps(m, 'guest', 3000, 6000);
  assert.equal(win(m), null);
  laps(m, 'guest', 9500);
  assert.equal(win(m), null, 'three each, but the host got there sooner');
  laps(m, 'guest', 15000);
  assert.equal(win(m), 'guest', 'four beats three, however long it took');
  const quick = match('spot');
  laps(quick, 'host', 2000, 5000, 9000, { end: 'up', ms: 12000 });
  laps(quick, 'guest', 1000, 2000, 3000);
  assert.equal(win(quick), 'guest', 'level on progress and already quicker: nothing left to decide');
  const going = match('spot');
  laps(going, 'host', 2000, 5000);
  laps(going, 'guest', 1000, 2000, 3000);
  assert.equal(win(going), null, 'nobody is over yet');
});

test('Follow the Dots (older match): further wins; level for level, less time tapping; only the level games can fail', () => {
  const seven = match('copy');
  laps(seven, 'host', ...steps(6, 4000), { end: 'fail', ms: 26000 });  // out on level 7
  laps(seven, 'guest', ...steps(5, 1000), { end: 'fail', ms: 5500 });  // out on level 6, much quicker
  assert.equal(win(seven), 'host', 'the 7 beats the 6');
  assert.equal(S.swLine(S.swState(seven).setup, S.swState(seven).run.host), 'out on level 7 (6 cleared, 24.00 s)');
  const both8 = match('copy');
  laps(both8, 'host', ...steps(8, 3000)); laps(both8, 'guest', ...steps(8, 2900));
  assert.equal(win(both8), 'guest', 'both cleared all eight: less time wins');
  assert.equal(S.swLine(S.swState(both8).setup, S.swState(both8).run.guest), 'all 8 levels, 23.20 s tapping');
  const same = match('copy');
  laps(same, 'host', ...steps(4, 3000), { end: 'fail', ms: 13000 });
  laps(same, 'guest', ...steps(4, 2500), { end: 'fail', ms: 15000 });
  assert.equal(win(same), 'guest', 'both out on level 5: the 10 s of tapping beats 12 s');
  const nope = match('hunt');
  laps(nope, 'host', 1000, { end: 'fail', ms: 2000 }, 3000);
  assert.equal(S.swState(nope).run.host.n, 2, 'fail means nothing outside the level games');
  assert.equal(S.swState(nope).run.host.end, null);
});

test('Memory Grid (older match) works like Follow the Dots; Pairs steps must name a new pair', () => {
  const f = match('flash');
  laps(f, 'host', ...steps(3, 2000), { end: 'fail', ms: 7000 });
  laps(f, 'guest', ...steps(2, 1000), { end: 'fail', ms: 3000 });
  assert.equal(win(f), 'host'); assert.equal(S.swState(f).run.host.end, 'fail');
  const p = match('pairs');
  laps(p, 'host', { n: 1, ms: 1000, k: 3 }, { n: 2, ms: 2000, k: 3 }, { n: 2, ms: 2100 }, { n: 2, ms: 2200, k: 8 }, { n: 2, ms: 2300, k: 5 });
  const r = S.swState(p).run.host;
  assert.equal(r.n, 2); assert.equal(r.ms, 2300); assert.deepEqual([...r.keys], [3, 5]);
  laps(p, 'host', ...[0, 1, 2, 4, 6, 7].map((k, i) => ({ n: 3 + i, ms: 3000 + i * 100, k })));
  assert.equal(S.swState(p).run.host.end, 'all');
});

test('the level games with the retry (sw.v = 2): a wrong tap never ends the run, its penalty is in ms', () => {
  const v2 = (g, extra = {}) => match(g, { sw: S.swPick('host', g), ...extra });
  assert.equal(v2('copy').sw.v, 2, 'new picks carry the version');
  assert.equal(S.swSetup(v2('copy')).retry, true); assert.equal(S.swSetup(match('copy')).retry, undefined, 'older matches don’t retry');
  for (const g of ['copy', 'flash']) {
    const m = v2(g);
    laps(m, 'host', 1000, { end: 'fail', ms: 2000, x: 1 }, { n: 2, ms: 4000, x: 1 });
    const r = S.swState(m).run.host;
    assert.equal(r.end, null, g + ': fail ends nothing'); assert.equal(r.n, 2); assert.equal(r.x, 1);
  }
  const m = v2('copy');
  laps(m, 'host', ...steps(7, 2000), { n: 8, ms: 14000 + 2 * S.SW_PENALTY, x: 2 }); // two wrong taps: 2 s on the clock
  laps(m, 'guest', ...steps(8, 1950)); // 15.6 s, no mistakes
  const st = S.swState(m);
  assert.equal(st.winner, 'guest', 'the penalty made the host slower');
  assert.equal(S.swLine(st.setup, st.run.host), 'all 8 levels in 16.00 s (2 wrong, +2 s)');
  assert.equal(S.swLine(st.setup, st.run.guest), 'all 8 levels in 15.60 s');
  const old = match('copy');
  laps(old, 'host', ...steps(8, 2000));
  assert.equal(S.swLine(S.swState(old).setup, S.swState(old).run.host), 'all 8 levels, 16.00 s tapping', 'older matches read as before');
});

test('junk in the log is skipped', () => {
  const m = match('ink');
  m.laps = {
    h000: { n: 1, ms: 1000 }, h001: { n: 3, ms: 2000 }, h002: { n: 2, ms: 500 }, h003: { n: 2, ms: 'soon' },
    h004: { n: 2, ms: 2100, x: 3 }, h005: { end: 'nap', ms: 2200 }, h1: { n: 3, ms: 2300 }, x000: { n: 3, ms: 2300 },
    h006: null, h007: { n: 3, ms: 9e9 }, h008: { end: 'up', ms: 2400, x: 1 }, h009: { n: 3, ms: 2500 },
    g000: { n: 1, ms: 800 },
  };
  const r = S.swState(m).run.host;
  assert.deepEqual({ ...r }, { n: 2, ms: 2100, t: 2400, x: 3, end: 'up' });
  assert.equal(S.swState(m).run.guest.n, 1, 'the guest’s keys are their own');
});

test('stats: wins, quickest full runs, Follow the Dots’ furthest, wrong taps, the log line', () => {
  const a = match('hunt', { id: 'a', created: 1 });
  laps(a, 'host', ...steps(25, 1000)); laps(a, 'guest', ...steps(10, 1000), { end: 'out', ms: 25000, x: 4 });
  const b = match('hunt', { id: 'b', created: 2 });
  laps(b, 'host', ...steps(25, 1200)); laps(b, 'guest', ...steps(25, 900));
  const c = match('copy', { id: 'c', created: 3 });
  laps(c, 'host', ...steps(5, 2000), { end: 'fail', ms: 11000, x: 1 }); laps(c, 'guest', ...steps(3, 1000), { end: 'fail', ms: 4000, x: 1 });
  const results = { a: { g: 'sw', w: 'host', at: 1 }, b: { g: 'sw', w: 'guest', at: 2 }, c: { g: 'sw', w: 'host', at: 3 } };
  const s = S.tableStats({ results }, [a, b, c]);
  assert.equal(s.played.sw, 3);
  assert.equal(s.sw.host.wins, 2); assert.equal(s.sw.guest.wins, 1);
  assert.equal(s.sw.host.hunt, 25000, 'the quicker of the host’s two full runs');
  assert.equal(s.sw.guest.hunt, 22500, 'a run that ran out of time isn’t a full one');
  assert.deepEqual({ ...s.sw.host.copy }, { n: 5, ms: 10000 }); assert.equal(s.sw.guest.copy.n, 3);
  assert.equal(s.sw.guest.misses, 5);
  assert.equal(s.sw.host.spot, null); assert.equal(s.sw.host.flash, null);
  assert.equal(s.log[0].note, 'Follow the Dots: out on level 6 (5 cleared, 10.00 s)');
  assert.equal(s.log[2].note, 'Number Hunt: all 25 in 25.00 s');
});

console.log(n + ' Sharp Wits tests passed.');
