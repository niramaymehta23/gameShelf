import assert from 'node:assert/strict';
import { load } from './load.mjs';
// The table stats (public/js/stats.js) worked out from hand-made match documents, through the
// games' real replay functions.
const S = load(['rps.js', 'connect4.js', 'battleships.js', 'hues.js', 'words.js', 'quickfire.js', 'stats.js'],
  ['tableStats', 'huState', 'hueApply', 'statsStep', 'statsShareOf', 'statsNextWin', 'statsOvertakes', 'statsCtx', 'statsBestDay', 'statsRpsPatterns', 'statsOverallPatterns', 'statsFav', 'STATS_GAME', 'statsPoints', 'statsDay'],
  { matchMedia: () => ({ matches: false }), GAMES: { c4: {}, bs: {}, hu: {}, qf: {} } });
let n = 0;
const test = (title, fn) => { fn(); console.log('  ok ' + title); n++; };

const HOST_STARTS = { r1: { host: 'rock', guest: 'scissors' }, r2: { host: 'paper', guest: 'rock' } };
const keys = (prefix, list, w = 3) => Object.fromEntries(list.map((v, i) => [prefix + String(i).padStart(w, '0'), v]));
// Connect Four: the host (red, first) stacks column 0; the guest wins with column 0 when it goes there
const c4 = (id, created, winner) => ({ id, game: 'c4', created, rps: HOST_STARTS,
  moves: keys('m', winner === 'host' ? [0, 1, 0, 1, 0, 1, 0] : [6, 0, 6, 0, 5, 0, 5, 0]) });
const table = (games) => ({ results: Object.fromEntries(games.map(([m, w]) => [m.id, { g: m.game, w }])) });
const stats = (games, extra = []) => S.tableStats(table(games), [...games.map(([m]) => m), ...extra]);

test('Connect Four: discs to win, the winning line, openings, who won after starting, the log line', () => {
  const s = stats([[c4('a', 1, 'host'), 'host'], [c4('b', 2, 'guest'), 'guest']]);
  assert.equal(s.c4.host.wins, 1); assert.equal(s.c4.host.fewest, 4); assert.equal(s.c4.host.lines.down, 1);
  assert.equal(s.c4.guest.fewest, 4);
  assert.deepEqual([...s.c4.host.opens], [1, 0, 0, 0, 0, 0, 1], 'the host started both, in columns 0 and 6');
  assert.deepEqual({ ...s.per.c4.toss.host }, { n: 2, won: 1 }); assert.equal(s.per.c4.toss.guest.n, 0, 'the guest went second');
  assert.equal(s.log[0].id, 'b', 'newest first'); assert.equal(s.log[1].note, 'four down with 4 discs');
});

test('streaks: current run and best run per player; a draw ends a run', () => {
  const g = [['a', 'host'], ['b', 'host'], ['c', 'guest'], ['d', 'host']].map(([id, w], i) => [c4(id, i + 1, w), w]);
  let s = stats(g);
  assert.deepEqual({ ...s.streak }, { seat: 'host', n: 1 });
  assert.deepEqual({ ...s.best }, { host: 2, guest: 1 });
  assert.deepEqual({ ...s.wins }, { host: 3, guest: 1 }); assert.equal(s.games, 4);
  s = stats([...g, [{ ...c4('e', 9, 'host'), moves: {} }, 'draw']]);
  assert.deepEqual({ ...s.streak }, { seat: null, n: 0 }); assert.equal(s.draws, 1);
});

test('wins per game, with draws, for the head-to-head bars', () => {
  const g = [['a', 'host'], ['b', 'guest'], ['c', 'host']].map(([id, w], i) => [c4(id, i + 1, w), w]);
  const s = stats([...g, [{ ...c4('d', 9, 'host'), moves: {} }, 'draw']]);
  assert.deepEqual({ ...s.split.c4 }, { host: 2, guest: 1, draw: 1 });
  assert.equal(s.split.bs, undefined, 'games nobody has finished have no bar');
});

test('a saved game that finished last counts last, whenever it was opened', () => {
  const saved = c4('old', 1, 'host'), quick = c4('new', 2, 'guest');
  const s = S.tableStats({ results: { old: { g: 'c4', w: 'host', at: 50 }, new: { g: 'c4', w: 'guest', at: 20 } } }, [saved, quick]);
  assert.deepEqual({ ...s.streak }, { seat: 'host', n: 1 });
  assert.equal(s.log[0].id, 'old'); assert.equal(s.log[0].at, 50);
});

test('Battleships: accuracy, best game, fewest shots to win, longest run of hits', () => {
  const fleet = [['carrier', 0], ['battleship', 1], ['cruiser', 2], ['submarine', 3], ['destroyer', 4]].map(([id, r]) => ({ id, r, c: 0, v: false }));
  const lens = [5, 4, 3, 3, 2], ship = lens.flatMap((len, r) => Array.from({ length: len }, (_, c) => ({ r, c })));
  // host misses, guest misses, three times over; then the host hits all 17 squares in a row
  const shots = [];
  for (let i = 0; i < 3; i++) shots.push({ r: 9, c: 9 - i }, { r: 9, c: 9 - i });
  shots.push(...ship);
  const m = { id: 'bs1', game: 'bs', created: 1, rps: HOST_STARTS, fleets: { host: fleet, guest: fleet }, shots: keys('s', shots) };
  const s = stats([[m, 'host']]);
  assert.equal(s.bs.host.shots, 20); assert.equal(s.bs.host.hits, 17);
  assert.equal(Math.round((s.bs.host.hits / s.bs.host.shots) * 100), 85);
  assert.equal(s.bs.host.fewest, 20); assert.equal(s.bs.host.run, 17); assert.equal(s.bs.host.best, 0.85);
  assert.equal(s.bs.guest.shots, 3); assert.equal(s.bs.guest.hits, 0); assert.equal(s.bs.guest.fewest, null);
  assert.equal(s.log[0].note, '17 hits from 20 shots');
  assert.equal(s.bs.host.firstHit, 4, 'three misses, then a hit'); assert.equal(s.bs.host.firstSink, 8, '…and the carrier went down on the eighth shot');
  assert.equal(s.bs.guest.firstHitN, 0, 'the guest never hit');
  assert.deepEqual({ ...s.bs.guest.lostFirst }, { carrier: 1 }, 'the guest lost the carrier first');
  assert.ok(Math.abs(s.per.bs.lead - S.statsStep(0, 1, 1)) < 1e-9, '85% aim, nothing hit back: as convincing as it gets');
});

test('Hues: fewest cards played to win, from a game played to the end', () => {
  // a simple player: the first card that goes, else draw, keep or pass
  const m = { id: 'hu1', game: 'hu', created: 1, hueVersion: 2, hueRules: 'custom', seed: 'stats-seed', rps: HOST_STARTS, plays: {} };
  let k = 0;
  for (let i = 0; i < 4000; i++) {
    const s = S.huState(m);
    if (s.winner) break;
    const by = s.turn, tries = [...s.hands[by].map((id) => ({ by, k: 'play', ids: [id], col: 0 })), { by, k: 'draw' }, { by, k: 'keep' }, { by, k: 'pass' }];
    const key = 'p' + String(k).padStart(5, '0');
    const mv = tries.find((t) => { try { S.hueApply(s, { ...t, at: 0 }, key); return true; } catch (_) { return false; } });
    m.plays[key] = { ...mv, at: 0 }; k++;
  }
  const w = S.huState(m).winner;
  assert.ok(w, 'the game finished');
  const played = Object.values(m.plays).filter((p) => p.k === 'play' && p.by === w).reduce((t, p) => t + p.ids.length, 0);
  const s = stats([[m, w]]);
  assert.equal(s.hu[w].wins, 1); assert.equal(s.hu[w].fewest, played);
  assert.ok(s.log[0].note.startsWith(`out of cards after playing ${played}`), s.log[0].note);
  // penalty cards one player dealt are the ones the other picked up
  const st = S.huState(m), picked = (x) => st.log.filter((e) => e.k === 'draw' && e.pen && e.by === x).reduce((t, e) => t + e.ids.length, 0);
  assert.equal(s.hu.host.dealt, picked('guest')); assert.equal(s.hu.guest.dealt, picked('host'));
  assert.ok(s.hu[w].comeback >= 0 && Number.isInteger(s.hu[w].comeback));
});

test('Quickfire: rounds, fastest word, average answer, giving up', () => {
  const picks = {}, ans = {};
  for (let r = 1; r <= 5; r++) {
    const key = 'r' + String(r).padStart(3, '0');
    picks[key] = { host: 'S', guest: 'T' };
    ans[key + 'h'] = { w: 'START', ms: r === 1 ? 1200 : 900 };
    ans[key + 'g'] = r === 1 ? { pass: true, ms: 300 } : { out: true, ms: 950 };
  }
  const m = { id: 'qf1', game: 'qf', created: 1, rps: HOST_STARTS, seed: 'x', qf: { by: 'host', mode: 'words', len: 5, side: 'start' }, picks, ans };
  const s = stats([[m, 'host']]);
  assert.equal(s.qf.host.wins, 1); assert.equal(s.qf.host.rounds, 5);
  assert.deepEqual({ ...s.qf.host.word }, { ms: 900, w: 'START' });
  assert.equal(s.qf.host.ms / s.qf.host.answers, 960);
  assert.equal(s.qf.guest.gaveUp, 1); assert.equal(s.qf.guest.word, null);
  assert.equal(s.log[0].note, '5–0 in Words');
  assert.deepEqual({ ...s.qf.host.w }, { n: 5, won: 5, a: 5, ms: 4800 }); assert.equal(s.qf.host.letters.S, 5); assert.equal(s.qf.guest.letters.T, 5);
  assert.ok(s.per.qf.lead > S.statsStep(0, 1, 0.5), '5–0 with quick words is a rout: it moves more than an ordinary win');
});

test('rock, paper, scissors counts every game played; unfinished games count for nothing else', () => {
  const unfinished = { id: 'u', game: 'c4', created: 5, rps: { r1: { host: 'paper', guest: 'paper' }, r2: { host: 'rock' } }, moves: {} };
  const s = stats([[c4('a', 1, 'host'), 'host']], [unfinished]);
  assert.equal(s.games, 1);
  assert.deepEqual([s.rps.host.rock, s.rps.host.paper, s.rps.host.throws], [1, 2, 3], 'a half-played round isn’t a throw');
  assert.deepEqual({ ...s.rps.host.opener }, { rock: 1, paper: 1, scissors: 0 });
  assert.equal(s.rps.host.tosses, 1); assert.equal(s.rps.guest.tosses, 0);
  assert.equal(s.rps.host.sweeps, 1, 'rock beat scissors, paper beat rock: 2–0');
});

test('games no longer on the shelf, and results without a document, are left out of the details', () => {
  const old = { id: 'ip', game: 'ip', created: 1, rps: HOST_STARTS };
  const s = S.tableStats({ results: { ip: { g: 'ip', w: 'host' }, gone: { g: 'c4', w: 'guest' } } }, [old]);
  assert.equal(s.games, 1, 'the IPOs game is gone; the Connect Four result still counts');
  assert.equal(s.wins.guest, 1); assert.equal(s.rps.host.throws, 0); assert.equal(s.log.length, 0);
  assert.equal(S.tableStats({}, []).games, 0);
});

// ---------- points ----------
const pts = (lead) => 100 * S.statsShareOf(lead);
const many = (list) => list.map(([id, w], i) => [c4(id, i + 1, w), w]);

test('points: a win between equals is about 5, a rout more, a scrape less, a draw pulls back to level', () => {
  const gain = (q) => pts(S.statsStep(0, 1, q)) - 50;
  assert.ok(Math.abs(gain(0.5) - 4.6) < 0.05, gain(0.5));
  assert.ok(gain(0) < gain(0.5) && gain(0.5) < gain(1));
  assert.ok(Math.abs(gain(1) / gain(0.5) - 1.25) < 0.01 && Math.abs(gain(0) / gain(0.5) - 0.75) < 0.01, 'a quarter more or less');
  assert.ok(Math.abs(pts(S.statsStep(0, 0, 0.5)) - (50 - gain(0.5))) < 1e-9, 'a loss mirrors a win');
  const ahead = S.statsStep(S.statsStep(0, 1), 1);
  assert.ok(pts(S.statsStep(ahead, 0.5)) < pts(ahead) && pts(S.statsStep(ahead, 0.5)) > 50, 'a draw moves the leader back towards 50–50, not past it');
  assert.equal(S.statsStep(0, 0.5, 1), 0, 'a draw between equals changes nothing, however it went');
});

test('points: a long run in one game slows down and never reaches 100', () => {
  let lead = 0; const gains = [];
  for (let i = 0; i < 40; i++) { const before = pts(lead); lead = S.statsStep(lead, 1, 1); gains.push(pts(lead) - before); }
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] < gains[i - 1], 'every win in a row is worth less than the one before');
  assert.ok(pts(lead) < 96 && gains[39] < 0.3, `40 routs in a row: ${pts(lead).toFixed(1)}, the last worth ${gains[39].toFixed(2)}`);
  const next = S.statsNextWin(lead);
  assert.ok(next.guest > 8 * next.host, 'the one behind gets far more for a win than the leader');
});

test('points: the trailing player catches up in fewer wins than the leader’s run', () => {
  let lead = 0;
  for (let i = 0; i < 10; i++) lead = S.statsStep(lead, 1);
  let back = 0;
  while (lead > 0) { lead = S.statsStep(lead, 0); back++; }
  assert.ok(back < 10, `ten wins in a row undone by ${back}`);
});

test('the score: every game on the shelf is worth 100, totals add up, one game can’t swamp it', () => {
  const s0 = S.tableStats({}, []);
  assert.deepEqual([s0.score.host, s0.score.guest, s0.score.pool], [200, 200, 400], 'four games on this test shelf, all level');
  const s = stats(many(Array.from({ length: 50 }, (_, i) => ['g' + i, 'host'])));
  assert.equal(s.score.host + s.score.guest, 400);
  assert.equal(s.score.series.length, 51, 'the start, then one point per finished game');
  assert.ok(s.score.host - 200 < 50, `fifty Connect Four wins in a row are worth less than one whole game: +${s.score.host - 200}`);
  assert.ok(s.score.series.every((p, i) => !i || p.host >= s.score.series[i - 1].host));
});

test('the score: the same on both phones, whatever order the documents arrive in, and old results still count', () => {
  const g = many([['a', 'host'], ['b', 'guest'], ['c', 'guest'], ['d', 'host'], ['e', 'guest']]);
  const one = stats(g), two = S.tableStats(table(g), g.map(([m]) => m).reverse());
  assert.deepEqual(JSON.parse(JSON.stringify(one.score)), JSON.parse(JSON.stringify(two.score)));
  const bare = S.tableStats({ results: { x: { g: 'c4', w: 'guest', at: 5 } } }, []);
  assert.equal(bare.score.guest - bare.score.host, 10, 'a result without its document is an ordinary win: about 5 points each way');
});

test('the score: overtakes are where the lead changed hands, ignoring level moments', () => {
  const s = stats(many([['a', 'host'], ['b', 'host'], ['c', 'guest'], ['d', 'guest'], ['e', 'guest'], ['f', 'host'], ['g', 'host'], ['h', 'host']]));
  const lead = s.score.series.map((p) => Math.sign(Math.round(p.host) - (400 - Math.round(p.host))));
  // two wins each way don't cancel out: the one behind gets more, so the guest is ahead after game four
  assert.deepEqual([...lead], [0, 1, 1, 1, -1, -1, -1, 1, 1]);
  assert.deepEqual([...s.score.overtakes], [4, 7], 'the guest went ahead after game four, the host back after game seven');
  assert.deepEqual([...S.statsOvertakes([{ host: 200 }, { host: 205 }, { host: 200 }, { host: 205 }], 400)], [], 'level and back is no overtake');
});

test('per game: form, current run, who won after starting, the game’s own points line', () => {
  const s = stats(many(Array.from({ length: 12 }, (_, i) => ['g' + i, i < 4 ? 'guest' : 'host'])));
  assert.equal(s.per.c4.form.length, 10); assert.deepEqual([...s.per.c4.form].slice(-3), ['host', 'host', 'host']);
  assert.deepEqual({ ...s.per.c4.streak }, { seat: 'host', n: 8 }); assert.equal(s.per.c4.best.guest, 4);
  assert.deepEqual({ ...s.toss.host }, { n: 12, won: 8 });
  assert.equal(s.per.c4.series.length, 13); assert.equal(s.per.c4.series[0], 50);
  assert.ok(Math.abs(s.per.c4.series[12] - pts(s.per.c4.lead)) < 1e-9);
});

// ---------- patterns ----------
const ctx = (me) => S.statsCtx(me, 'Sam');
const list = (a) => [...a]; // arrays made in the sandbox, as this realm's
// host opens and wins straight down column 3 every time
const middle = (id, i) => [{ id, game: 'c4', created: i, rps: HOST_STARTS, moves: keys('m', [3, 1, 3, 1, 3, 1, 3]) }, 'host'];

test('patterns: Connect Four openings and winning lines, only from enough games', () => {
  const five = stats(Array.from({ length: 5 }, (_, i) => middle('m' + i, i + 1)));
  assert.deepEqual(list(S.STATS_GAME.c4.patterns(five, ctx('guest'))), [], 'five games are too few to call it a habit');
  const six = stats(Array.from({ length: 6 }, (_, i) => middle('m' + i, i + 1)));
  assert.deepEqual(list(S.STATS_GAME.c4.patterns(six, ctx('guest'))), ['Sam opens in the middle column 100% of the time (6 of 6).', 'Sam’s wins mostly go straight down (6 of 6).']);
  assert.deepEqual(list(S.STATS_GAME.c4.patterns(six, ctx('host'))), ['You open in the middle column 100% of the time (6 of 6).', 'Your wins mostly go straight down (6 of 6).']);
  assert.equal(S.STATS_GAME.c4.glance(six, ctx('host')), 'Quickest win: 4 discs, by you');
});

test('patterns: a favourite needs a clear lead, not a tie', () => {
  assert.equal(S.statsFav({ a: 3, b: 3 }), null);
  assert.equal(S.statsFav({ a: 4, b: 1 }), null, 'five is below the minimum');
  assert.deepEqual({ ...S.statsFav({ a: 4, b: 2 }) }, { k: 'a', n: 4, of: 6 });
  assert.equal(S.statsFav({ a: 3, b: 2, c: 2 }, 6, 0.5), null, 'under half');
});

test('rock, paper, scissors: sweeps and deciders, and the throw after a win or a loss', () => {
  // the host sweeps with rock then paper; the guest, beaten by rock, copies it
  const sweep = (id, i) => [{ ...c4(id, i, 'host'), rps: { r1: { host: 'rock', guest: 'scissors' }, r2: { host: 'paper', guest: 'rock' } } }, 'host'];
  const decider = { ...c4('d', 99, 'guest'), rps: { r1: { host: 'rock', guest: 'paper' }, r2: { host: 'scissors', guest: 'paper' }, r3: { host: 'rock', guest: 'scissors' } } };
  const s = stats([...Array.from({ length: 6 }, (_, i) => sweep('s' + i, i + 1)), [decider, 'guest']]);
  assert.deepEqual([s.rps.host.tosses, s.rps.host.sweeps, s.rps.host.deciders], [7, 6, 1]);
  assert.deepEqual({ ...s.rps.host.after.win }, { n: 7, stay: 0, theirs: 0, third: 7 }, 'after winning with rock the host went paper (and from scissors to rock)');
  assert.deepEqual({ ...s.rps.guest.after.loss }, { n: 7, stay: 0, theirs: 7, third: 0 }, 'and in the decider, beaten by scissors, went scissors');
  assert.deepEqual(list(S.statsRpsPatterns(s, ctx('host'))), [
    'After winning a round, you nearly always change throw (7 of 7).',
    'You open with rock 100% of the time (7 of 7).',
    'After losing a round, Sam often copies the throw that beat them (7 of 7).',
    'Sam opens with scissors 86% of the time (6 of 7).',
  ]);
});

test('patterns: the toss and the best day', () => {
  // the host wins every toss and eight of ten games, all on one day; then two more games the next day
  const g = many(Array.from({ length: 10 }, (_, i) => ['t' + i, i < 8 ? 'host' : 'guest']));
  const s = S.tableStats(table(g), g.map(([m]) => m), (at) => (at < 9 ? 'day one' : 'day two'));
  assert.deepEqual(list(S.statsOverallPatterns(s, ctx('guest'))), ['When Sam wins the toss, Sam goes on to win 80% of the time (8 of 10).']);
  assert.deepEqual({ ...s.days['day one'] }, { n: 8, host: 8, guest: 0, draw: 0, at: 1 });
  assert.equal(S.statsBestDay(s, 'host'), s.days['day one']);
  assert.equal(S.statsBestDay(s, 'guest'), null, 'two wins is no best day');
});

test('the score is the cards added up, and days are UTC days, the same on both phones', () => {
  const g = many([['a', 'host'], ['b', 'guest'], ['c', 'host']]);
  const s = stats(g);
  const cards = Object.values(s.per).reduce((t, p) => t + S.statsPoints(p.lead).host, 0);
  assert.equal(s.score.host, cards); assert.equal(s.score.guest, 400 - cards);
  assert.equal(S.statsDay(Date.UTC(2026, 10, 12, 23, 30)), '2026-11-12', 'half past eleven at night, UTC');
});

// ---------- Word Wheel and Sharp Wits, with their real replays ----------
const X = load(['rps.js', 'hues.js', 'wheels.js', 'wordwheel.js', 'sharpwits.js', 'stats.js'], ['tableStats', 'WW_WHEELS', 'STATS_GAME', 'statsCtx', 'statsStep'],
  { matchMedia: () => ({ matches: false }), GAMES: { ww: {}, sw: {} } });

test('Word Wheel: a race given up from ahead is an ordinary win, never a negative margin', () => {
  const words = X.WW_WHEELS[3].words.split(' ');
  const f = [['host', words[0]], ['host', words[1]], ['host', words[2]], ['host', words[3]], ['guest', words[4]]].map(([by, w]) => ({ by, w }));
  const m = { id: 'w', game: 'ww', rps: HOST_STARTS, ww: { by: 'host', n: 3 }, finds: keys('f', [...f, { by: 'host', up: true }]) };
  const s = X.tableStats({ results: { w: { g: 'ww', w: 'guest', at: 1 } } }, [m]);
  assert.equal(s.ww.guest.wins, 1); assert.equal(s.ww.guest.biggest, null, 'no "biggest win" from a give-up');
  assert.equal(s.ww.host.words, 4);
  assert.equal(s.per.ww.lead, X.statsStep(0, 0, 0.5));
});

test('Sharp Wits: per race records, how convincing, and patterns from six races', () => {
  const laps = (letter, step) => keys(letter, Array.from({ length: 25 }, (_, i) => ({ n: i + 1, ms: (i + 1) * step, x: 0 })));
  const race = (id, i) => ({ id, game: 'sw', created: i, rps: HOST_STARTS, seed: id, sw: { by: 'host', g: 'hunt' }, laps: { ...laps('h', 1000), ...laps('g', 1500) } });
  const one = X.tableStats({ results: { a: { g: 'sw', w: 'host', at: 1 } } }, [race('a', 1)]);
  assert.deepEqual({ ...one.sw.host.games.hunt }, { n: 1, won: 1, done: 1, ms: 25000 });
  assert.equal(one.sw.host.hunt, 25000); assert.equal(one.sw.guest.hunt, 37500); assert.equal(one.sw.host.picks.hunt, 1);
  assert.equal(one.per.sw.lead, X.statsStep(0, 1, (37500 / 25000 - 1) / 0.6), 'half as quick again: most of a rout');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const six = X.tableStats({ results: Object.fromEntries(ids.map((id, i) => [id, { g: 'sw', w: 'host', at: i + 1 }])) }, ids.map(race));
  const name = six.sw && X.STATS_GAME.sw.patterns(six, X.statsCtx('host', 'Sam'));
  assert.ok(name.some((t) => /^You have won 6 of 6 .* races\.$/.test(t)), name.join(' / '));
  assert.ok(name.some((t) => /^When you pick, it’s usually .* \(6 of 6\)\.$/.test(t)), name.join(' / '));
  const five = X.tableStats({ results: Object.fromEntries(ids.slice(0, 5).map((id, i) => [id, { g: 'sw', w: 'host', at: i + 1 }])) }, ids.slice(0, 5).map(race));
  assert.equal(X.STATS_GAME.sw.patterns(five, X.statsCtx('host', 'Sam')).length, 0, 'five races are too few');
});

console.log(`${n} stats tests passed.`);
