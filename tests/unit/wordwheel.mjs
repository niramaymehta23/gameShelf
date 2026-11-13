import assert from 'node:assert/strict';
import fs from 'node:fs';
import { load } from './load.mjs';
// Word Wheel's replay (public/js/wordwheel.js): which finds count, the score and the winner, from
// hand-made match documents (version 1: the RPS winner spins and the first to five ends it; version 2: no
// RPS, and the game goes on after the win); the refusals the phone gives before writing; and the wheel
// each table spins.
const W = load(['rps.js', 'hues.js', 'wheels.js', 'wordwheel.js'], ['wwState', 'wwSetup', 'wwRefusal', 'wwPick', 'wwClueWord', 'wwSkipsRPS', 'wwHere', 'WW_WHEELS'], { matchMedia: () => ({ matches: false }) });
let n = 0;
const test = (title, fn) => { fn(); console.log('  ok ' + title); n++; };

const HOST_STARTS = { r1: { host: 'rock', guest: 'scissors' }, r2: { host: 'paper', guest: 'rock' } };
const WHEEL = 3, words = W.WW_WHEELS[WHEEL].words.split(' ');
const finds = (list) => Object.fromEntries(list.map(([by, w], i) => ['f' + String(i).padStart(3, '0'), { by, w }]));
const game = (list, ww = { by: 'host', n: WHEEL }) => ({ id: 'x', game: 'ww', rps: HOST_STARTS, ww, finds: finds(list) });
const scored = (st) => [...st.finds.map((f) => f.by + ':' + f.w)];
// version 2: no RPS, opened by `by`; `list` entries are [by, word] or [by, 'UP'] (giving up / I'm done)
const game2 = (list, by = 'guest') => ({ id: 'x', game: 'ww', wwVersion: 2, ww: { by, n: WHEEL }, here: { host: true, guest: true },
  finds: Object.fromEntries(list.map(([s, w], i) => ['f' + String(i).padStart(3, '0'), w === 'UP' ? { by: s, up: true } : { by: s, w }])) });
const plain = (o) => JSON.parse(JSON.stringify(o));

test('finds count in key order, one point each', () => {
  const st = W.wwState(game([['host', words[0]], ['guest', words[1]], ['host', words[2]]]));
  assert.deepEqual({ ...st.score }, { host: 2, guest: 1 });
  assert.deepEqual(scored(st), ['host:' + words[0], 'guest:' + words[1], 'host:' + words[2]]);
  assert.equal(st.winner, null);
});

test('each player finds their own words: both can have the same one, but only once each', () => {
  const st = W.wwState(game([['guest', words[0]], ['host', words[0]], ['guest', words[0]], ['host', words[0]]]));
  assert.deepEqual({ ...st.score }, { host: 1, guest: 1 });
  assert.deepEqual(scored(st), ['guest:' + words[0], 'host:' + words[0]]);
  assert.ok(st.found.host.has(words[0]) && st.found.guest.has(words[0]));
});

test('words not on the wheel, junk and strangers are skipped', () => {
  const st = W.wwState(game([['host', 'ZZZZ'], ['host', words[0].toLowerCase()], ['nobody', words[1]], ['host', null], ['guest', 42], ['host', words[2]]]));
  assert.deepEqual(scored(st), ['host:' + words[2]]);
  const holes = W.wwState({ ...game([]), finds: { f000: null, f001: 'x', f002: { by: 'guest', w: words[4] } } });
  assert.deepEqual(scored(holes), ['guest:' + words[4]]);
});

test('the fifth word wins, and nothing after it counts', () => {
  const list = [0, 1, 2, 3].map((i) => ['guest', words[i]]);
  const st = W.wwState(game([...list, ['host', words[4]], ['guest', words[5]], ['host', words[6]], ['guest', words[7]]]));
  assert.equal(st.winner, 'guest');
  assert.deepEqual({ ...st.score }, { host: 1, guest: 5 });
  assert.equal(st.finds.length, 6);
});

test('giving up: the other player wins there and then, and nothing after counts', () => {
  const st = W.wwState({ ...game([['host', words[0]], ['host', words[1]], ['guest', words[2]]]), finds: { ...finds([['host', words[0]], ['host', words[1]], ['guest', words[2]]]), f003: { by: 'host', up: true }, f004: { by: 'guest', w: words[3] }, f005: { by: 'guest', up: true } } });
  assert.equal(st.winner, 'guest'); assert.equal(st.gaveUp, 'host');
  assert.deepEqual({ ...st.score }, { host: 2, guest: 1 });
  assert.equal(W.wwState(game([['guest', words[0]]])).gaveUp, null);
  const odd = W.wwState({ ...game([]), finds: { f000: { by: 'nobody', up: true }, f001: { by: 'host', up: 'yes' } } });
  assert.equal(odd.winner, null, 'a give-up from nobody, or not quite one, is skipped');
});

test('version 2: no RPS, and whoever opened it picked the wheel', () => {
  const m = game2([['host', words[0]]]);
  assert.equal(W.wwSkipsRPS(m), true); assert.equal(W.wwSkipsRPS(game([])), false, 'older games keep RPS');
  assert.deepEqual(plain(W.wwSetup(m)), { by: 'guest', n: WHEEL });
  assert.deepEqual(plain(W.wwSetup(game2([], 'host'))), { by: 'host', n: WHEEL });
  for (const by of ['nobody', null]) assert.equal(W.wwSetup(game2([], by)), null);
  assert.equal(W.wwState(m).score.host, 1);
  assert.equal(W.wwHere({ ...m, here: { host: true } }, 'guest'), false, 'the race waits for both at the wheel');
  assert.equal(W.wwHere({ ...m, here: { host: true } }, 'host'), true);
  assert.equal(W.wwHere(game([]), 'guest'), true, 'version 1 had RPS for that');
});

test('version 2: the first to five wins for good, and the game goes on until the other has five too', () => {
  const race = [0, 1, 2, 3, 4].map((i) => ['host', words[i]]);
  const st = W.wwState(game2([['guest', words[9]], ...race, ['host', words[5]], ['guest', words[10]], ['guest', words[0]], ['host', words[6]]]));
  assert.equal(st.winner, 'host'); assert.equal(st.over, false);
  assert.deepEqual(plain(st.atWin), { host: 5, guest: 1 }, 'the result: the score when the race was won');
  assert.deepEqual(plain(st.score), { host: 5, guest: 3 }, 'the winner’s later words don’t score; the other’s do');
  assert.deepEqual(plain(st.extras), { host: 2, guest: 0 });
  assert.deepEqual(plain(st.finds.filter((f) => f.extra).map((f) => f.w)), [words[5], words[6]]);
  assert.ok(st.found.host.has(words[6]) && st.found.guest.has(words[0]));
  const done = W.wwState(game2([['guest', words[9]], ...race, ['guest', words[10]], ['guest', words[11]], ['guest', words[12]], ['host', words[5]], ['guest', words[13]], ['guest', words[14]], ['host', words[6]]]));
  assert.equal(done.winner, 'host'); assert.equal(done.over, true);
  assert.deepEqual(plain(done.score), { host: 5, guest: 5 });
  assert.deepEqual(plain(done.atWin), { host: 5, guest: 1 });
  assert.equal(done.extras.host, 1, 'nothing after the other’s fifth counts');
  assert.equal(done.found.guest.has(words[14]), false);
});

test('version 2: I’m done; the other’s ends the game, the winner’s only stops their extras', () => {
  const race = [0, 1, 2, 3, 4].map((i) => ['guest', words[i]]);
  const stop = W.wwState(game2([['host', words[9]], ...race, ['host', words[10]], ['host', 'UP'], ['host', words[11]], ['guest', words[5]]]));
  assert.equal(stop.winner, 'guest'); assert.equal(stop.over, true); assert.equal(stop.gaveUp, null);
  assert.deepEqual(plain(stop.stopped), { host: true, guest: false });
  assert.deepEqual(plain(stop.score), { host: 2, guest: 5 }); assert.deepEqual(plain(stop.atWin), { host: 1, guest: 5 });
  const winnerStops = W.wwState(game2([...race, ['guest', words[5]], ['guest', 'UP'], ['guest', words[6]], ['host', words[0]], ['host', words[1]]]));
  assert.equal(winnerStops.over, false, 'the other plays on');
  assert.deepEqual(plain(winnerStops.stopped), { host: false, guest: true });
  assert.equal(winnerStops.extras.guest, 1, 'nothing more from the winner once they’re done');
  assert.equal(winnerStops.score.host, 2);
  const twice = W.wwState(game2([...race, ['guest', 'UP'], ['guest', 'UP'], ['host', 'UP']]));
  assert.equal(twice.over, true); assert.equal(twice.winner, 'guest');
});

test('version 2: giving up before anyone has five ends it, as before', () => {
  const st = W.wwState(game2([['host', words[0]], ['guest', 'UP'], ['host', words[1]]]));
  assert.equal(st.winner, 'host'); assert.equal(st.gaveUp, 'guest'); assert.equal(st.over, true);
  assert.deepEqual(plain(st.atWin), { host: 1, guest: 0 }); assert.equal(st.score.host, 1);
});

test('a hint is about the most everyday word of six letters or fewer that you haven’t found', () => {
  const st = W.wwState(game([['host', words[0]]]));
  const short = words.filter((w) => w.length <= 6);
  assert.equal(W.wwClueWord(st, 'guest'), short[0]);
  assert.equal(W.wwClueWord(st, 'host'), short.find((w) => w !== words[0]));
});

test('no middle letter: any word from the wheel counts, a doubled letter twice', () => {
  // CONDEMNED: NEED and DEED use its two Es (and two Ds), and none of them needs the old middle D
  const n = W.WW_WHEELS.findIndex((x) => x.nine.split(' ').includes('CONDEMNED'));
  const st = W.wwState(game([['host', 'NEED'], ['host', 'NEON'], ['host', 'COME'], ['guest', 'DEED'], ['guest', 'MOOD']], { by: 'host', n }));
  assert.deepEqual(scored(st), ['host:NEED', 'host:NEON', 'host:COME', 'guest:DEED']);
  assert.equal(W.wwRefusal(st, 'ONCE', 'guest'), null);
  assert.equal(W.wwRefusal(st, 'MOOD', 'guest').k, 'letters');
});

test('only the RPS winner can spin, and only a real wheel', () => {
  assert.equal(W.wwState(game([['host', words[0]]], { by: 'guest', n: WHEEL })).setup, null);
  for (const bad of [-1, 100, 2.5, '3', null]) assert.equal(W.wwSetup(game([], { by: 'host', n: bad })), null);
  assert.equal(W.wwSetup({ rps: {}, ww: { by: 'host', n: 1 } }), null, 'no RPS winner yet');
  const st = W.wwState(game([], { by: 'host', n: 99 }));
  assert.equal(st.wheel.n, 99); assert.ok(st.wheel.set.size >= 20);
});

test('refusals: too short, letters the wheel hasn’t got, plural, not a word, already yours', () => {
  const st = W.wwState(game([['guest', words[0]]]));
  const x = st.wheel, missing = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((c) => !x.l.includes(c));
  assert.deepEqual({ ...W.wwRefusal(st, x.l.slice(0, 3), 'host') }, { k: 'short' });
  assert.deepEqual({ ...W.wwRefusal(st, x.l.slice(0, 3) + missing, 'host') }, { k: 'letters' });
  const once = [...x.l].find((c) => x.l.indexOf(c) === x.l.lastIndexOf(c));
  assert.deepEqual({ ...W.wwRefusal(st, once.repeat(4), 'host') }, { k: 'letters' }, 'a letter four times that’s on the wheel once');
  assert.deepEqual({ ...W.wwRefusal(st, words[0], 'guest') }, { k: 'found' });
  assert.equal(W.wwRefusal(st, words[0], 'host'), null, 'the partner having it doesn’t matter');
  assert.equal(W.wwRefusal(st, words[1], 'guest'), null);
  const fake = x.l.slice(0, 5);
  if (!x.set.has(fake)) assert.equal(W.wwRefusal(st, fake, 'host').k, 'word');
  // a plural of a listed word: any wheel with an S and a word that takes one
  for (let i = 0; i < W.WW_WHEELS.length; i++) {
    const s2 = W.wwState(game([], { by: 'host', n: i })), y = s2.wheel;
    const w = y.words.find((v) => !v.endsWith('S') && v.length < 9 && [...(v + 'S')].every((ch, _, all) => all.filter((c) => c === ch).length <= [...y.l].filter((c) => c === ch).length));
    if (w && !y.set.has(w + 'S')) { assert.equal(W.wwRefusal(s2, w + 'S', 'host').k, 'plural'); return; }
  }
  assert.fail('no wheel to test a plural on');
});

test('a table spins every wheel once before any comes round again', () => {
  const all = new Set(Array.from({ length: 100 }, (_, i) => W.wwPick('ABCD', i)));
  assert.equal(all.size, 100);
  assert.equal(W.wwPick('ABCD', 100), W.wwPick('ABCD', 0));
  const seen = [0, 1, 2].map((i) => W.wwPick('ABCD', i));
  assert.equal(W.wwPick('ABCD', 0, seen), W.wwPick('ABCD', 3), 'wheels this phone has seen (quit games) are passed over');
  assert.notDeepEqual([0, 1, 2].map((i) => W.wwPick('ABCD', i)), [0, 1, 2].map((i) => W.wwPick('WXYZ', i)), 'tables have their own order');
});

test('table stats: wins, words found, the longest word and nine-letter words', () => {
  const S = load(['rps.js', 'hues.js', 'wheels.js', 'wordwheel.js', 'stats.js'], ['tableStats'], { matchMedia: () => ({ matches: false }), GAMES: { ww: {} } });
  const nine = words.find((w) => w.length === 9), short = words.filter((w) => w.length === 4);
  const m = game([['guest', nine], ['host', short[0]], ['guest', short[1]], ['guest', short[2]], ['guest', short[3]], ['guest', short[4]]]);
  const s = S.tableStats({ results: { x: { g: 'ww', w: 'guest', at: 1 } } }, [m]);
  assert.equal(s.played.ww, 1);
  assert.equal(s.ww.guest.wins, 1); assert.equal(s.ww.guest.words, 5); assert.equal(s.ww.host.words, 1);
  assert.equal(s.ww.guest.nines, 1); assert.equal(s.ww.guest.longest.w, nine); assert.equal(s.ww.host.longest.w, short[0]);
  assert.equal(s.log[0].note, `5–1, the wheel’s nine-letter word was ${W.WW_WHEELS[WHEEL].nine.split(' ')[0]}`);
  const gave = { ...game([['host', short[0]]]), id: 'y', finds: { f000: { by: 'host', w: short[0] }, f001: { by: 'guest', up: true } } };
  const s2 = S.tableStats({ results: { y: { g: 'ww', w: 'host', at: 1 } } }, [gave]);
  assert.equal(s2.ww.host.wins, 1);
  assert.ok(s2.log[0].note.startsWith('1–0 when the other gave up'), s2.log[0].note);
  // version 2: the result is the race; words after it count as words found, never as wins or score
  const race = [0, 1, 2, 3, 4].map((i) => ['host', short[i]]);
  const v2 = { ...game2([['guest', short[5]], ...race, ['host', nine], ['guest', short[6]], ['guest', 'UP']]), id: 'z' };
  const s3 = S.tableStats({ results: { z: { g: 'ww', w: 'host', at: 1 } } }, [v2]);
  assert.equal(s3.ww.host.wins, 1); assert.equal(s3.ww.guest.wins, 0);
  assert.equal(s3.ww.host.words, 6); assert.equal(s3.ww.guest.words, 2); assert.equal(s3.ww.host.nines, 1);
  assert.ok(s3.log[0].note.startsWith('5–1, '), s3.log[0].note);
  assert.equal(s3.rps.host.throws + s3.rps.guest.throws + s3.rps.host.tosses + s3.rps.guest.tosses, 0, 'no RPS, and the habits don’t trip over it');
});

// Games from before version 2 (RPS winner spins, the first to five ends it) must replay exactly as they
// did: a few hundred seeded documents, compared with tests/unit/wordwheel-golden.json (written by the code
// before version 2). Only the fields the replay had then are compared.
//   node tests/unit/wordwheel.mjs --write   rewrites it (only when an old-game replay change is intended)
test('older games replay exactly as before (golden results)', () => {
  const GOLDEN = 'tests/unit/wordwheel-golden.json';
  const rnd = (seed) => { let a = 0x9e3779b9 ^ seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const cases = {};
  for (let i = 0; i < 300; i++) {
    const r = rnd(700 + i), any = (arr) => arr[Math.floor(r() * arr.length)];
    const wheel = Math.floor(r() * W.WW_WHEELS.length), list = W.WW_WHEELS[wheel].words.split(' ');
    const rps = i % 3 ? HOST_STARTS : { r1: { host: 'rock', guest: 'paper' }, r2: { host: 'scissors', guest: 'rock' } };
    const starter = rps === HOST_STARTS ? 'host' : 'guest';
    const m = { id: 'ww' + i, game: 'ww', rps, ww: i % 17 === 3 ? { by: starter === 'host' ? 'guest' : 'host', n: wheel } : { by: starter, n: wheel }, finds: {} };
    const n = Math.floor(r() * 22);
    for (let k = 0; k < n; k++) {
      const by = r() < 0.03 ? 'nobody' : any(['host', 'guest']), x = r();
      m.finds['f' + String(k).padStart(3, '0')] = x < 0.04 ? { by, up: true } : x < 0.08 ? { by, w: 'QQQQ' } : x < 0.12 ? null : { by, w: any(list.slice(0, 12)) };
    }
    const st = W.wwState(m);
    cases['ww' + i] = JSON.stringify({ setup: st.setup, n: st.wheel && st.wheel.n, finds: st.finds, found: { host: [...st.found.host].sort(), guest: [...st.found.guest].sort() }, score: st.score, winner: st.winner, gaveUp: st.gaveUp });
  }
  if (process.argv.includes('--write')) { fs.writeFileSync(GOLDEN, JSON.stringify(cases, null, 1) + '\n'); return; }
  const want = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  const bad = Object.keys({ ...want, ...cases }).filter((k) => want[k] !== cases[k]);
  assert.deepEqual(bad, [], 'old Word Wheel replays changed for: ' + bad.join(', '));
  assert.ok(Object.values(want).filter((v) => JSON.parse(v).winner).length > 40, 'the golden games include plenty of finished ones');
});

console.log(`wordwheel: ${n} passed`);
