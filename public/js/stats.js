'use strict';
// ================= stats: what the saved logs say about the two of you =================
// Nothing here is stored. Every finished game is in table.results, and its match document still
// holds the whole log, so tableStats() replays them with the games' own replay functions, the same
// way the boards are drawn. Games finished before there were stats count too.
//
// Points (docs/stats-scoring.md): each game on the shelf is worth 100 points split between you, kept
// as an Elo-style lead that moves by surprise. A win takes points from the other player, fewer the
// further ahead the winner already is in that game, and a convincing win (each game's `q`) moves a
// little more. The overall score is the sum over every game on the shelf, so no game is worth more
// than 100 of it, and whoever's behind can always catch up.
//
// Each game's stats are one block in STATS_GAME: seat() is a player's empty record, add() adds one
// finished game and returns {note (for the log), q (0 a scrape … 1 a rout), starter?}, and glance(),
// rows() and patterns() turn the records into the card line, the records and the handwritten notes.

const STATS_LOG = 30;      // games in the log, newest first
const STATS_FORM = 10;     // results in a form line
const STATS_MIN = 6;       // a habit or pattern is only told from at least this many cases
const STATS_HANDS = ['rock', 'paper', 'scissors'];
const STATS_SEATS = ['host', 'guest'];
const STATS_POINTS = { k: 32, low: 0.75, high: 1.25 }; // Elo K per player; how much a scrape / a rout counts

const seatsOf = (f) => ({ host: f(), guest: f() });
const lowest = (a, b) => (a == null || b < a ? b : a);
const highest = (a, b) => (a == null || b > a ? b : a);
const statsClamp = (x) => (x > 1 ? 1 : x > 0 ? x : 0); // NaN counts as 0
const statsAvg = (sum, n) => (n ? sum / n : null);
const statsBump = (counts, k) => { counts[k] = (counts[k] || 0) + 1; };

// ---------- points ----------
// The host's share (0–1) of a game's 100 points, from the lead in rating points (400 = 10 to 1).
const statsShareOf = (lead) => 1 / (1 + 10 ** (-lead / 400));
// One finished game: r is the host's result (1 won, 0 lost, .5 drawn), q how convincing it was.
function statsStep(lead, r, q) {
  const { k, low, high } = STATS_POINTS;
  const m = r === 0.5 ? 1 : low + (high - low) * statsClamp(q == null ? 0.5 : q);
  // rounded so the phones (V8, JavaScriptCore) can't drift apart by a last digit from game to game
  return Math.round((lead + 2 * k * m * (r - statsShareOf(lead))) * 1e6) / 1e6;
}
// A game's points as whole numbers, host first (the card shows these; the score adds them up).
const statsPoints = (lead) => statsRound(100 * statsShareOf(lead), 100);
// What an ordinary next win in this game would be worth to each of you, in points.
function statsNextWin(lead) {
  const now = 100 * statsShareOf(lead);
  return { host: 100 * statsShareOf(statsStep(lead, 1, 0.5)) - now, guest: now - 100 * statsShareOf(statsStep(lead, 0, 0.5)) };
}
// Whole points for both, adding up to the pool, the same on both phones.
const statsRound = (host, pool) => { const x = Math.round(host); return { host: x, guest: pool - x }; };
// Who leads a rounded score, or null when level.
const statsLeader = (p) => (p.host > p.guest ? 'host' : p.guest > p.host ? 'guest' : null);
// Where the lead changed hands in a series of {host, guest} (rounded): indices of the games that did it.
function statsOvertakes(series, pool) {
  const out = []; let leader = null;
  series.forEach((p, i) => {
    const l = statsLeader(statsRound(p.host, pool));
    if (l && leader && l !== leader) out.push(i);
    if (l) leader = l;
  });
  return out;
}

// ---------- the replay ----------
// The day a game finished, in UTC so both phones agree even in different time zones.
const statsDay = (at) => new Date(at).toISOString().slice(0, 10);
function statsRun(x, w) {
  if (w !== 'host' && w !== 'guest') { x.streak = { seat: null, n: 0 }; return; }
  x.streak = x.streak.seat === w ? { seat: w, n: x.streak.n + 1 } : { seat: w, n: 1 };
  x.best[w] = Math.max(x.best[w], x.streak.n);
}
const statsAfter = () => ({ n: 0, stay: 0, theirs: 0, third: 0 });

// table: the table document; matches: every match document at the table (finished or not).
// Games go in the order they finished (results[id].at); results from before that was kept use created.
function tableStats(table, matches, day = statsDay) {
  const byId = {};
  for (const m of matches) if (m && m.id && GAMES[m.game]) byId[m.id] = m;
  const shelf = Object.keys(STATS_GAME).filter((g) => GAMES[g]);
  const results = (table && table.results) || {};
  const done = Object.keys(results)
    .filter((id) => results[id] && GAMES[results[id].g] && STATS_GAME[results[id].g])
    .map((id) => ({ id, g: results[id].g, w: results[id].w, m: byId[id] || null, at: results[id].at || (byId[id] && byId[id].created) || 0 }))
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

  const pool = 100 * shelf.length;
  const s = {
    games: done.length, wins: seatsOf(() => 0), draws: 0, streak: { seat: null, n: 0 }, best: seatsOf(() => 0),
    played: {}, split: {}, log: [], form: [], days: {},
    toss: seatsOf(() => ({ n: 0, won: 0 })), // the games each of you started (won the toss), and how many of them you won
    rps: seatsOf(() => ({ rock: 0, paper: 0, scissors: 0, throws: 0, opener: { rock: 0, paper: 0, scissors: 0 }, tosses: 0, sweeps: 0, deciders: 0,
      after: { win: statsAfter(), loss: statsAfter(), draw: statsAfter() } })),
    per: {},
    score: { pool, host: pool / 2, guest: pool / 2, series: [{ host: pool / 2, guest: pool / 2, at: 0, g: null, w: null }], overtakes: [] },
  };
  for (const g of shelf) {
    s.played[g] = 0;
    s[g] = seatsOf(STATS_GAME[g].seat);
    s.per[g] = { lead: 0, form: [], streak: { seat: null, n: 0 }, best: seatsOf(() => 0), toss: seatsOf(() => ({ n: 0, won: 0 })), series: [50] };
  }

  for (const d of done) {
    const w = d.w === 'host' || d.w === 'guest' ? d.w : 'draw', per = s.per[d.g];
    const res = (d.m && STATS_GAME[d.g].add(d.m, s[d.g], d)) || {};
    const starter = d.m ? (res.starter !== undefined ? res.starter : rpsState(d.m).starter) : null;
    s.played[d.g]++;
    (s.split[d.g] ||= { host: 0, guest: 0, draw: 0 })[w]++;
    if (w === 'draw') s.draws++; else s.wins[w]++;
    statsRun(s, w); statsRun(per, w);
    s.form.push(w); per.form.push(w);
    if (starter === 'host' || starter === 'guest') for (const t of [s.toss, per.toss]) { t[starter].n++; if (w === starter) t[starter].won++; }
    if (d.at) { const x = (s.days[day(d.at)] ||= { n: 0, host: 0, guest: 0, draw: 0, at: d.at }); x.n++; x[w]++; }
    // points: this game's lead moves; the total is every game's share added up
    per.lead = statsStep(per.lead, w === 'host' ? 1 : w === 'guest' ? 0 : 0.5, res.q);
    per.series.push(100 * statsShareOf(per.lead));
    const host = shelf.reduce((t, g) => t + statsPoints(s.per[g].lead).host, 0);
    s.score.series.push({ host, guest: pool - host, at: d.at, g: d.g, w });
    if (d.m) s.log.push({ id: d.id, g: d.g, w, at: d.at, note: res.note || '' });
  }
  Object.assign(s.score, statsRound(s.score.series[s.score.series.length - 1].host, pool));
  s.score.overtakes = statsOvertakes(s.score.series, pool);
  s.form = s.form.slice(-STATS_FORM);
  for (const g of shelf) s.per[g].form = s.per[g].form.slice(-STATS_FORM);

  // rock, paper, scissors: every game played here, finished or not
  for (const m of Object.values(byId)) {
    const st = rpsState(m);
    st.rounds.forEach((r, i) => {
      const prev = st.rounds[i - 1];
      for (const seat of STATS_SEATS) {
        const p = s.rps[seat], hand = r[seat];
        if (!STATS_HANDS.includes(hand)) continue;
        p[hand]++; p.throws++;
        if (i === 0) p.opener[hand]++;
        if (!prev) continue;
        // the throw after a won, lost or drawn round: the same again, the one the other just threw, or the third
        const a = p.after[prev.w === seat ? 'win' : prev.w ? 'loss' : 'draw'];
        a.n++; a[hand === prev[seat] ? 'stay' : hand === prev[other(seat)] ? 'theirs' : 'third']++;
      }
    });
    if (st.starter) { const p = s.rps[st.starter]; p.tosses++; p[st.wins[other(st.starter)] ? 'deciders' : 'sweeps']++; }
  }

  s.log = s.log.reverse().slice(0, STATS_LOG);
  return s;
}

// ---------- words for the patterns ----------
// The most common key in counts when it's a clear favourite: {k, n, of}, or null.
function statsFav(counts, min = STATS_MIN, share = 0.5) {
  let of = 0, top = null, tie = false;
  for (const k of Object.keys(counts)) {
    of += counts[k];
    if (top == null || counts[k] > counts[top]) { top = k; tie = false; } else if (counts[k] === counts[top]) tie = true;
  }
  if (of < min || top == null || tie || counts[top] / of < share) return null;
  return { k: top, n: counts[top], of };
}
const statsDash = '–';
const statsPct = (x) => (x == null ? statsDash : Math.round(x * 100) + '%');
const statsSecs = (ms) => (ms == null ? statsDash : (ms / 1000).toFixed(2) + ' s');
const statsSecs1 = (ms) => (ms == null ? statsDash : (ms / 1000).toFixed(1) + ' s');
const statsNum = (n) => (n == null ? statsDash : String(n));
const statsNum1 = (n) => (n == null ? statsDash : String(Math.round(n * 10) / 10));
// "70% of the time (7 of 10)"
const statsShare = (n, of) => `${Math.round((n / of) * 100)}%`;
// Who's who, from this phone: names, verbs that agree ("you open", "Sam opens") and possessives.
function statsCtx(me, P) {
  const you = (x) => x === me;
  return {
    me, them: other(me), P,
    name: (x) => (you(x) ? 'You' : P), lc: (x) => (you(x) ? 'you' : P),
    pos: (x) => (you(x) ? 'Your' : `${P}’s`), posLc: (x) => (you(x) ? 'your' : `${P}’s`),
    v: (x, mine, theirs) => (you(x) ? mine : theirs),
  };
}

// ---------- each game ----------
const C4_COLS = ['far-left', 'second', 'third', 'middle', 'fifth', 'sixth', 'far-right'];
const BS_SQUARES = () => FLEET.reduce((t, f) => t + f.len, 0);
// one row of records: [label, value from a player's record, how to show it, 'hi'/'lo' marks the better]
const STATS_GAME = {
  c4: {
    seat: () => ({ wins: 0, fewest: null, discs: 0, opens: [0, 0, 0, 0, 0, 0, 0], lines: { across: 0, down: 0, diagonal: 0 } }),
    add(m, rec) {
      const st = c4State(m), first = st.moves[0];
      if (first) rec[first.who].opens[first.col]++;
      if (!st.winner) return { note: st.draw ? 'board full, a draw' : '' };
      const discs = st.moves.filter((x) => x.who === st.winner).length, r = rec[st.winner];
      const [a, b] = st.line, way = a[0] === b[0] ? 'across' : a[1] === b[1] ? 'down' : 'diagonal';
      r.wins++; r.discs += discs; r.fewest = lowest(r.fewest, discs); r.lines[way]++;
      return { note: `four ${way === 'diagonal' ? 'on a diagonal' : way} with ${discs} discs`, q: statsClamp((16 - discs) / 10) };
    },
    glance(s, c) {
      const best = STATS_SEATS.filter((x) => s.c4[x].fewest != null).sort((x, y) => s.c4[x].fewest - s.c4[y].fewest)[0];
      return best ? `Quickest win: ${s.c4[best].fewest} discs, by ${c.lc(best)}` : '';
    },
    rows: () => [
      ['Fewest discs to win', (r) => r.fewest, statsNum, 'lo'],
      ['Discs per win', (r) => statsAvg(r.discs, r.wins), statsNum1, 'lo'],
      ['Four across', (r) => r.lines.across, statsNum, 'hi'],
      ['Four down', (r) => r.lines.down, statsNum, 'hi'],
      ['Four on a diagonal', (r) => r.lines.diagonal, statsNum, 'hi'],
    ],
    patterns(s, c) {
      const out = [];
      for (const x of [c.me, c.them]) {
        const r = s.c4[x], f = statsFav({ ...r.opens });
        if (f) out.push(`${c.name(x)} ${c.v(x, 'open', 'opens')} in the ${C4_COLS[f.k]} column ${statsShare(f.n, f.of)} of the time (${f.n} of ${f.of}).`);
        const l = statsFav(r.lines, STATS_MIN, 0.6);
        if (l) out.push(`${c.pos(x)} wins mostly go ${l.k === 'diagonal' ? 'on a diagonal' : l.k === 'down' ? 'straight down' : 'across'} (${l.n} of ${l.of}).`);
      }
      return out;
    },
  },

  bs: {
    seat: () => ({ wins: 0, shots: 0, hits: 0, best: null, fewest: null, run: 0, firstHit: 0, firstHitN: 0, firstSink: 0, firstSinkN: 0, lostFirst: {} }),
    add(m, rec) {
      const st = bsState(m);
      for (const seat of STATS_SEATS) {
        const r = rec[seat], mine = st.shots.filter((x) => x.shooter === seat);
        const lost = st.sunk[seat][0];
        if (lost) statsBump(r.lostFirst, lost);
        if (!mine.length) continue;
        r.shots += mine.length; r.hits += st.hits[seat];
        r.best = highest(r.best, st.hits[seat] / mine.length);
        let run = 0;
        for (const x of mine) { run = x.hit ? run + 1 : 0; r.run = Math.max(r.run, run); }
        const hit = mine.findIndex((x) => x.hit), sink = mine.findIndex((x) => x.sunk);
        if (hit >= 0) { r.firstHit += hit + 1; r.firstHitN++; }
        if (sink >= 0) { r.firstSink += sink + 1; r.firstSinkN++; }
      }
      if (!st.winner) return { note: '' };
      const w = st.winner, l = other(w), r = rec[w];
      r.wins++; r.fewest = lowest(r.fewest, st.fired[w]);
      // good aim, and few of your own squares hit
      const q = 0.6 * statsClamp((st.hits[w] / st.fired[w] - 0.2) / 0.35) + 0.4 * (1 - st.hits[l] / BS_SQUARES());
      return { note: `${st.hits[w]} hits from ${st.fired[w]} shots`, q };
    },
    glance(s, c) {
      const aim = (x) => statsPct(statsAvg(s.bs[x].hits, s.bs[x].shots));
      return s.bs[c.me].shots || s.bs[c.them].shots ? `Aim: you ${aim(c.me)}, ${c.P} ${aim(c.them)}` : '';
    },
    rows: () => [
      ['Accuracy', (r) => statsAvg(r.hits, r.shots), statsPct, 'hi'],
      ['Best game', (r) => r.best, statsPct, 'hi'],
      ['Fewest shots to win', (r) => r.fewest, statsNum, 'lo'],
      ['Shots to the first hit', (r) => statsAvg(r.firstHit, r.firstHitN), statsNum1, 'lo'],
      ['Shots to sink a first ship', (r) => statsAvg(r.firstSink, r.firstSinkN), statsNum1, 'lo'],
      ['Most hits in a row', (r) => r.run, statsNum, 'hi'],
    ],
    patterns(s, c) {
      const out = [];
      for (const x of [c.me, c.them]) {
        const f = statsFav(s.bs[x].lostFirst, STATS_MIN, 0.4);
        if (f) out.push(`${c.pos(x)} ${FLEET_BY[f.k].name.toLowerCase()} is usually the first ship to go (${f.n} of ${f.of} games).`);
      }
      return out;
    },
  },

  hu: {
    seat: () => ({ wins: 0, fewest: null, pickup: 0, dealt: 0, callouts: 0, caught: 0, hues: 0, comeback: 0, comebacks: 0 }),
    add(m, rec) {
      const st = huState(m), n = { host: HUE_HAND, guest: HUE_HAND }, behind = { host: 0, guest: 0 };
      // hand sizes through the game, for comebacks
      for (const e of st.log) {
        if (!rec[e.by]) continue;
        if (e.k === 'play') {
          n[e.by] -= e.ids.length;
          if (HUE_DECK[e.ids[e.ids.length - 1]].k === 'trade') [n.host, n.guest] = [n.guest, n.host];
        } else if (e.k === 'draw') {
          n[e.by] += e.ids.length;
          if (e.pen) { rec[e.by].pickup = Math.max(rec[e.by].pickup, e.ids.length); rec[other(e.by)].dealt += e.ids.length; }
        } else if (e.k === 'callout') {
          n[e.who] += e.ids.length; rec[e.by].callouts++; if (rec[e.who]) rec[e.who].caught++;
        } else if (e.k === 'hues') rec[e.by].hues++;
        for (const x of STATS_SEATS) behind[x] = Math.max(behind[x], n[x] - n[other(x)]);
      }
      if (!st.winner) return { note: '' };
      const w = st.winner, r = rec[w], left = st.hands[other(w)].length;
      const cards = st.log.reduce((t, e) => t + (e.k === 'play' && e.by === w ? e.ids.length : 0), 0);
      r.wins++; r.fewest = lowest(r.fewest, cards); r.comeback = Math.max(r.comeback, behind[w]);
      if (behind[w] >= 4) r.comebacks++;
      return { note: `out of cards after playing ${cards}` + (behind[w] >= 4 ? `, from ${behind[w]} cards behind` : ''), q: statsClamp((left - 1) / 8) };
    },
    glance(s, c) {
      const back = STATS_SEATS.filter((x) => s.hu[x].comeback >= 2).sort((x, y) => s.hu[y].comeback - s.hu[x].comeback)[0];
      if (back) return `Biggest comeback: ${s.hu[back].comeback} cards down, by ${c.lc(back)}`;
      const best = STATS_SEATS.filter((x) => s.hu[x].fewest != null).sort((x, y) => s.hu[x].fewest - s.hu[y].fewest)[0];
      return best ? `Quickest win: ${s.hu[best].fewest} cards, by ${c.lc(best)}` : '';
    },
    rows: () => [
      ['Fewest cards to win', (r) => r.fewest, statsNum, 'lo'],
      ['Biggest comeback (cards behind)', (r) => r.comeback, statsNum, 'hi'],
      ['Biggest pickup', (r) => r.pickup, statsNum],
      ['Penalty cards dealt', (r) => r.dealt, statsNum, 'hi'],
      ['Called Hues!', (r) => r.hues, statsNum],
      ['Call-outs', (r) => r.callouts, statsNum, 'hi'],
      ['Caught out', (r) => r.caught, statsNum, 'lo'],
    ],
    patterns(s, c) {
      const out = [];
      for (const x of [c.me, c.them]) {
        const r = s.hu[x], o = s.hu[other(x)];
        if (s.played.hu < STATS_MIN) break;
        if (r.caught >= 3 && r.caught >= 2 * o.caught) out.push(`${c.name(x)} ${c.v(x, 'forget', 'forgets')} to call Hues: caught out ${r.caught} times to ${o.caught}.`);
        if (r.comebacks >= 3) out.push(`${c.name(x)} ${c.v(x, 'have', 'has')} won from four or more cards behind ${r.comebacks} times.`);
      }
      return out;
    },
  },

  qf: {
    seat: () => ({ wins: 0, rounds: 0, word: null, sum: null, answers: 0, ms: 0, gaveUp: 0, w: { n: 0, won: 0, a: 0, ms: 0 }, s: { n: 0, won: 0, a: 0, ms: 0 }, letters: {} }),
    add(m, rec) {
      const st = qfState(m);
      for (const round of st.rounds) {
        if (round.phase !== 'done') continue;
        if (round.w) rec[round.w].rounds++;
        for (const seat of STATS_SEATS) {
          const a = round.ans[seat], r = rec[seat], t = r[round.type];
          t.n++; if (round.w === seat) t.won++;
          if (round.type === 'w' && round.picks[seat]) statsBump(r.letters, round.picks[seat]);
          if (a && a.pass) r.gaveUp++;
          if (!a || !a.ok) continue;
          r.answers++; r.ms += a.ms; t.a++; t.ms += a.ms;
          if (round.type === 'w' && (!r.word || a.ms < r.word.ms)) r.word = { ms: a.ms, w: a.w };
          if (round.type === 's' && (!r.sum || a.ms < r.sum.ms)) r.sum = { ms: a.ms, x: round.x, y: round.y, op: round.op };
        }
      }
      if (!st.winner) return { note: '' };
      const w = st.winner, l = other(w);
      rec[w].wins++;
      // the margin, and how quick the winner's right answers were (a word in 4 s or a sum in 1.5 s is quick)
      let sp = 0, k = 0;
      for (const round of st.rounds) {
        const a = round.ans && round.ans[w];
        if (a && a.ok) { sp += round.type === 'w' ? statsClamp((20000 - a.ms) / 16000) : statsClamp((8000 - a.ms) / 6500); k++; }
      }
      const q = 0.6 * statsClamp((st.score[w] - st.score[l]) / st.setup.to) + 0.4 * (k ? sp / k : 0.5);
      return { note: `${st.score[w]}–${st.score[l]} in ${QF_MODES[st.setup.mode].name}`, q };
    },
    glance(s, c) {
      const avg = (x) => statsAvg(s.qf[x].ms, s.qf[x].answers);
      return s.qf[c.me].answers || s.qf[c.them].answers ? `Average answer: you ${statsSecs1(avg(c.me))}, ${c.P} ${statsSecs1(avg(c.them))}` : '';
    },
    rows: () => [
      ['Rounds won', (r) => r.rounds, statsNum, 'hi'],
      ['Fastest word', (r) => r.word && r.word.ms, statsSecs, 'lo'],
      ['Fastest sum', (r) => r.sum && r.sum.ms, statsSecs, 'lo'],
      ['Average word', (r) => statsAvg(r.w.ms, r.w.a), statsSecs, 'lo'],
      ['Average sum', (r) => statsAvg(r.s.ms, r.s.a), statsSecs, 'lo'],
      ['Words rounds won', (r) => statsAvg(r.w.won, r.w.n), statsPct, 'hi'],
      ['Sums rounds won', (r) => statsAvg(r.s.won, r.s.n), statsPct, 'hi'],
      ['Gave up', (r) => r.gaveUp, statsNum],
    ],
    patterns(s, c) {
      const out = [];
      for (const [t, name] of [['w', 'Words'], ['s', 'Sums']]) {
        const n = s.qf[c.me][t].n, x = [c.me, c.them].find((y) => n >= 8 && s.qf[y][t].won / n >= 0.6);
        if (x) out.push(`${c.name(x)} ${c.v(x, 'win', 'wins')} ${statsShare(s.qf[x][t].won, n)} of ${name} rounds (${s.qf[x][t].won} of ${n}).`);
        const a = statsAvg(s.qf[c.me][t].ms, s.qf[c.me][t].a), b = statsAvg(s.qf[c.them][t].ms, s.qf[c.them][t].a);
        if (s.qf[c.me][t].a >= 8 && s.qf[c.them][t].a >= 8 && Math.max(a, b) >= 1.2 * Math.min(a, b)) {
          const q = a < b ? c.me : c.them;
          out.push(`${c.name(q)} ${c.v(q, 'are', 'is')} quicker at ${name}: ${statsSecs1(Math.min(a, b))} on average to ${c.posLc(other(q))} ${statsSecs1(Math.max(a, b))}.`);
        }
      }
      for (const x of [c.me, c.them]) {
        const f = statsFav(s.qf[x].letters, 8, 0.25);
        if (f) out.push(`${c.pos(x)} favourite letter is ${f.k} (${f.n} of ${f.of} picks).`);
      }
      return out;
    },
  },

  ww: {
    seat: () => ({ wins: 0, words: 0, letters: 0, long: 0, longest: null, nines: 0, biggest: null }),
    add(m, rec) {
      const st = wwState(m);
      for (const f of st.finds) {
        const r = rec[f.by];
        r.words++; r.letters += f.w.length;
        if (f.w.length >= 6) r.long++;
        if (f.w.length === 9) r.nines++;
        if (!r.longest || f.w.length > r.longest.w.length) r.longest = { w: f.w };
      }
      if (!st.winner) return { note: '' };
      // atWin: the score when the race was won (Word Wheel version 2 keeps playing after it)
      const w = st.winner, l = other(w), sc = st.atWin || st.score, gap = sc[w] - sc[l];
      rec[w].wins++;
      if (!st.gaveUp) rec[w].biggest = highest(rec[w].biggest, gap);
      // a race given up (even from ahead) counts as an ordinary win
      return { note: `${sc[w]}–${sc[l]}${st.gaveUp ? ' when the other gave up' : ''}, the wheel’s nine-letter word was ${st.wheel.nine[0]}`, q: st.gaveUp ? 0.5 : statsClamp(gap / WW_TO) };
    },
    glance(s, c) {
      const best = STATS_SEATS.filter((x) => s.ww[x].longest).sort((x, y) => s.ww[y].longest.w.length - s.ww[x].longest.w.length)[0];
      return best ? `Longest word: ${s.ww[best].longest.w}, by ${c.lc(best)}` : '';
    },
    rows: () => [
      ['Words found', (r) => r.words, statsNum, 'hi'],
      ['Average word length', (r) => statsAvg(r.letters, r.words), statsNum1, 'hi'],
      ['Six letters or more', (r) => r.long, statsNum, 'hi'],
      ['Longest word', (r) => r.longest && r.longest.w.length, statsNum, 'hi'],
      ['Nine-letter words', (r) => r.nines, statsNum, 'hi'],
      ['Biggest win (words)', (r) => r.biggest, statsNum, 'hi'],
    ],
    patterns(s, c) {
      const a = s.ww[c.me], b = s.ww[c.them];
      if (a.words < 15 || b.words < 15) return [];
      const la = a.letters / a.words, lb = b.letters / b.words;
      if (Math.abs(la - lb) < 0.3) return [];
      const x = la > lb ? c.me : c.them;
      return [`${c.name(x)} ${c.v(x, 'find', 'finds')} longer words: ${statsNum1(Math.max(la, lb))} letters on average to ${c.posLc(other(x))} ${statsNum1(Math.min(la, lb))}.`];
    },
  },

  sl: {
    seat: () => ({ wins: 0, cards: 0, blanks: 0, passes: 0, margin: 0, biggest: null, made: {} }),
    add(m, rec) {
      const st = slState(m);
      const made = { host: new Set(), guest: new Set() };
      for (const e of st.log) {
        if (e.k === 'pass') rec[e.by].passes++;
        else { const r = rec[e.by]; r.cards++; if (SL_CARDS[e.id] === '*') r.blanks++; made[e.by].add(e.word); }
      }
      for (const x of STATS_SEATS) for (const w of made[x]) statsBump(rec[x].made, w); // games each word was made in
      if (!st.winner) return { note: '' };
      let q = 0.5;
      if (st.winner !== 'draw') {
        const w = st.winner, r = rec[w], gap = st.hands[other(w)].length - st.hands[w].length;
        r.wins++; r.margin += gap; r.biggest = highest(r.biggest, gap);
        q = statsClamp(gap / 6);
      }
      return { note: st.reason === 'empty' ? `all ten cards played${st.race && st.refreshes ? `, ${st.refreshes} fresh ${st.refreshes === 1 ? 'word' : 'words'}` : ''}, ending on ${st.word}` : `${st.hands.host.length}–${st.hands.guest.length} cards left, blocked on ${st.word}`, q };
    },
    glance(s, c) {
      const best = STATS_SEATS.filter((x) => s.sl[x].biggest != null).sort((x, y) => s.sl[y].biggest - s.sl[x].biggest)[0];
      return best ? `Biggest win: ${s.sl[best].biggest} ${s.sl[best].biggest === 1 ? 'card' : 'cards'} clear, by ${c.lc(best)}` : '';
    },
    rows: () => [
      ['Cards played', (r) => r.cards, statsNum, 'hi'],
      ['Average win (cards)', (r) => statsAvg(r.margin, r.wins), statsNum1, 'hi'],
      ['Biggest win (cards)', (r) => r.biggest, statsNum, 'hi'],
      ['Blanks played', (r) => r.blanks, statsNum],
      ['Times stuck', (r) => r.passes, statsNum],
    ],
    patterns(s, c) {
      const out = [];
      for (const x of [c.me, c.them]) {
        const made = s.sl[x].made, top = Object.keys(made).sort((a, b) => made[b] - made[a] || (a < b ? -1 : 1))[0];
        if (s.played.sl >= STATS_MIN && top && made[top] >= 4) out.push(`${c.name(x)} ${c.v(x, 'keep', 'keeps')} making ${top} (in ${made[top]} of ${s.played.sl} games).`);
      }
      return out;
    },
  },

  // Sharp Wits: per seat and per race, r[race] the quickest full run (ms) or, in the level games, the best
  // {n, ms}; games[race] how many raced, won and finished (and their time); picks[race] when they chose
  sw: {
    seat: () => ({ wins: 0, runs: 0, misses: 0, games: {}, picks: {}, ...Object.fromEntries(Object.keys(SW_GAMES).map((g) => [g, null])) }),
    add(m, rec) {
      const st = swState(m);
      if (!st.setup) return { note: '' };
      const g = st.setup.g, levels = SW_GAMES[g].levels;
      if (rec[st.setup.by]) statsBump(rec[st.setup.by].picks, g);
      for (const seat of STATS_SEATS) {
        const run = st.run[seat], r = rec[seat], x = (r.games[g] ||= { n: 0, won: 0, done: 0, ms: 0 });
        r.runs++; r.misses += run.x; x.n++;
        if (levels) { if (run.n && (!r[g] || swBeats(run, r[g]))) r[g] = { n: run.n, ms: run.ms }; }
        else if (run.end === 'all') { x.done++; x.ms += run.ms; r[g] = lowest(r[g], run.ms); }
      }
      if (!st.winner) return { note: '' };
      if (st.winner === 'draw') return { note: `${SW_GAMES[g].name}, a dead heat: ${swLine(st.setup, st.run.host)}`, q: 0.5 };
      const w = st.winner, a = st.run[w], b = st.run[other(w)];
      rec[w].wins++; rec[w].games[g].won++;
      // as far, and how much quicker (60% quicker is a rout); or how much further
      const q = a.n === b.n ? statsClamp((b.ms / Math.max(a.ms, 1) - 1) / 0.6) : statsClamp(0.4 + (2 * (a.n - b.n)) / st.setup.to);
      return { note: `${SW_GAMES[g].name}: ${swLine(st.setup, a)}`, q };
    },
    glance(s, c) {
      const n = (g) => (s.sw.host.games[g] ? s.sw.host.games[g].n : 0);
      const g = Object.keys(SW_GAMES).filter(n).sort((a, b) => n(b) - n(a))[0];
      return g ? `Most raced: ${SW_GAMES[g].name}, ${s.sw[c.me].games[g].won}–${s.sw[c.them].games[g].won}` : '';
    },
    rows(s) {
      const out = [];
      for (const g of Object.keys(SW_GAMES)) {
        if (!s.sw.host.games[g]) continue;
        const name = SW_GAMES[g].name;
        // with retries (sw.v 2) nearly everyone gets through every level, so the time it took says more
        if (SW_GAMES[g].levels) out.push([`${name}: furthest level`, (r) => r[g] && r[g].n, statsNum, 'hi'], [`Fastest ${name}`, (r) => (r[g] && r[g].n >= SW_GAMES[g].to ? r[g].ms : null), statsSecs, 'lo']);
        else out.push([`Fastest ${name}`, (r) => r[g], statsSecs, 'lo'], [`${name}: average`, (r) => r.games[g] && statsAvg(r.games[g].ms, r.games[g].done), statsSecs, 'lo']);
      }
      out.push(['Wrong taps per race', (r) => statsAvg(r.misses, r.runs), statsNum1, 'lo']);
      return out;
    },
    patterns(s, c) {
      const out = [];
      for (const g of Object.keys(SW_GAMES)) {
        const n = s.sw.host.games[g] ? s.sw.host.games[g].n : 0;
        const x = [c.me, c.them].find((y) => n >= STATS_MIN && s.sw[y].games[g].won / n >= 0.7);
        if (x) out.push(`${c.name(x)} ${c.v(x, 'have', 'has')} won ${s.sw[x].games[g].won} of ${n} ${SW_GAMES[g].name} races.`);
      }
      for (const x of [c.me, c.them]) {
        const f = statsFav(s.sw[x].picks);
        if (f) out.push(`When ${c.lc(x)} ${c.v(x, 'pick', 'picks')}, it’s usually ${SW_GAMES[f.k].name} (${f.n} of ${f.of}).`);
      }
      return out;
    },
  },
};

// Rock, paper, scissors: the habits worth telling, from rounds after a win or a loss.
function statsRpsPatterns(s, c) {
  const out = [];
  for (const x of [c.me, c.them]) {
    const p = s.rps[x], win = p.after.win, loss = p.after.loss;
    if (win.n >= STATS_MIN && win.stay / win.n >= 0.6) out.push(`After winning a round, ${c.lc(x)} ${c.v(x, 'stick', 'sticks')} with the same throw ${statsShare(win.stay, win.n)} of the time (${win.stay} of ${win.n}).`);
    else if (win.n >= STATS_MIN && win.stay / win.n <= 0.15) out.push(`After winning a round, ${c.lc(x)} nearly always ${c.v(x, 'change', 'changes')} throw (${win.n - win.stay} of ${win.n}).`);
    if (loss.n >= STATS_MIN && loss.third / loss.n >= 0.6) out.push(`After losing a round, ${c.lc(x)} usually ${c.v(x, 'switch', 'switches')} to what beats the winning throw (${loss.third} of ${loss.n}).`);
    else if (loss.n >= STATS_MIN && loss.theirs / loss.n >= 0.5) out.push(`After losing a round, ${c.lc(x)} often ${c.v(x, 'copy', 'copies')} the throw that beat ${c.v(x, 'you', 'them')} (${loss.theirs} of ${loss.n}).`);
    else if (loss.n >= STATS_MIN && loss.stay / loss.n >= 0.6) out.push(`After losing a round, ${c.lc(x)} ${c.v(x, 'stick', 'sticks')} with the same throw (${loss.stay} of ${loss.n}).`);
    const f = statsFav(p.opener, STATS_MIN, 0.5);
    if (f) out.push(`${c.name(x)} ${c.v(x, 'open', 'opens')} with ${f.k} ${statsShare(f.n, f.of)} of the time (${f.n} of ${f.of}).`);
  }
  return out;
}
// Across every game: who wins after winning the toss, and the best days.
function statsOverallPatterns(s, c) {
  const out = [];
  for (const x of [c.me, c.them]) {
    const t = s.toss[x];
    if (t.n >= 8 && Math.abs(t.won / t.n - 0.5) >= 0.15) out.push(`When ${c.lc(x)} ${c.v(x, 'win', 'wins')} the toss, ${c.lc(x)} ${c.v(x, 'go', 'goes')} on to win ${statsShare(t.won, t.n)} of the time (${t.won} of ${t.n}).`);
  }
  return out;
}
// The day with the most wins for a seat (at least three), or null.
function statsBestDay(s, seat) {
  let best = null;
  for (const d of Object.values(s.days)) if (d[seat] >= 3 && (!best || d[seat] > best[seat] || (d[seat] === best[seat] && d.n < best.n))) best = d;
  return best;
}

// ---------- the sheet ----------
// The rules let a phone read a match it knows the id of, not list them all, so this fetches the
// finished games (table.results) and the saved and current ones (for rock, paper, scissors).
async function loadTableStats() {
  const t = G.table;
  const ids = new Set([...Object.keys(t.results || {}), ...Object.values(t.saved || {}), t.current].filter(Boolean));
  const snaps = await Promise.all([...ids].map((id) => Net.doc(matchPath(id)).get()));
  return tableStats(t, snaps.filter((s) => s.exists).map((s) => s.data()));
}
// The sheet has two faces: the score and a card per game, and one card's full stats (with a way back).
function showStats() {
  Sound.tap();
  const body = h('div', { class: 'stats' }, h('p', { class: 'stats-foot' }, 'Adding it all up…'));
  openSheet({ title: 'All the stats', sub: 'From every game you’ve finished at this table', body, actions: [{ label: 'Back to the shelf', kind: 'ghost' }] });
  let s = null;
  const go = (key) => {
    Sound.tap();
    body.replaceChildren(...(key ? statsDetail(s, key, () => go(null)) : statsHome(s, go)));
    const box = body.closest('.sheet-content');
    if (box) box.scrollTop = key ? body.offsetTop - box.offsetTop : 0;
    if (key) body.querySelector('.st-back')?.focus({ preventScroll: true });
  };
  loadTableStats().then((x) => { s = x; body.replaceChildren(...statsHome(s, go)); }, (e) => {
    console.warn('stats', e);
    body.replaceChildren(h('p', { class: 'stats-foot' }, 'Couldn’t reach the table. Try again when you’re connected.'));
  });
}

// ---------- the pictures ----------
// Painted on the sheet's paper: you are always blue, your partner red (--chart-me, --chart-them), draws
// grey. Every bar and slice carries its number, so nothing depends on telling colours apart.
const STATS_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="14" fill="none" stroke="#c4482f" stroke-width="10" opacity=".85"/><circle cx="20" cy="20" r="14" fill="none" stroke="#2f68ad" stroke-width="10" stroke-dasharray="52 88" transform="rotate(-90 20 20)" opacity=".85"/></svg>';
const STATS_BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const STATS_MORE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const statsWho = (x) => (x === G.seat ? 'You' : firstName(partnerName()));
const statsDate = (at) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const statsUtcDate = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); // a statsDay

// Head to head: one bar split into your wins, draws and theirs, with the numbers on it.
function statsSplit(a, b, draws = 0) {
  const total = a + b + draws;
  const seg = (n, cls, label) => (n ? h('span', { class: 'st-seg ' + cls, style: `flex-grow:${n}`, title: label }, String(n)) : null);
  return h('div', { class: 'st-split', role: 'img', 'aria-label': `${statsWho(G.seat)} ${a}, ${statsWho(other(G.seat))} ${b}${draws ? `, ${draws} drawn` : ''}` },
    total ? [seg(a, 'me', `${statsWho(G.seat)}: ${a}`), seg(draws, 'draw', `Drawn: ${draws}`), seg(b, 'them', `${statsWho(other(G.seat))}: ${b}`)] : h('span', { class: 'st-seg none' }, 'none yet'));
}
// One record for both of you: your bar grows left from the middle, theirs right, longest for the
// bigger number; `better` ('hi' or 'lo') marks the leader.
function statsDuel(label, a, b, show = statsNum, better = null) {
  const top = Math.max(a || 0, b || 0) || 1;
  const lead = better && a != null && b != null && a !== b ? ((better === 'hi') === (a > b) ? 'me' : 'them') : null;
  const side = (v, who) => h('div', { class: `st-half ${who}` + (lead === who ? ' lead' : '') },
    h('span', { class: 'st-bar', style: `width:${v ? Math.max(4, (v / top) * 100) : 0}%` }), h('b', null, show(v)));
  return h('div', { class: 'st-duel', role: 'img', 'aria-label': `${label}: ${statsWho(G.seat)} ${show(a)}, ${statsWho(other(G.seat))} ${show(b)}` },
    h('span', { class: 'st-label' }, label), side(a, 'me'), side(b, 'them'));
}
const statsDuels = (rows, get) => h('div', { class: 'st-duels' }, ...rows.map(([label, f, show, better]) => statsDuel(label, f(get(G.seat)), f(get(other(G.seat))), show, better)));
// A pie (a ring) of one player's rock, paper and scissors, with the painted hands as its key.
function statsDonut(p, who) {
  const r = 38, C = 2 * Math.PI * r, gap = p.throws > 1 ? 1.6 : 0;
  let at = 0, arcs = '';
  for (const k of STATS_HANDS) {
    const len = p.throws ? (p[k] / p.throws) * C : 0;
    if (len > gap) arcs += `<circle class="st-arc hand-${k}" cx="50" cy="50" r="${r}" stroke-dasharray="${len - gap} ${C - len + gap}" stroke-dashoffset="${-at}"><title>${cap(k)}: ${p[k]}</title></circle>`;
    at += len;
  }
  const ring = svgEl(`<svg class="st-donut" viewBox="0 0 100 100" aria-hidden="true"><circle class="st-arc empty" cx="50" cy="50" r="${r}"/><g transform="rotate(-90 50 50)">${arcs}</g></svg>`);
  return h('figure', { class: 'st-pie', role: 'img', 'aria-label': `${who}: ` + STATS_HANDS.map((k) => `${k} ${statsPart(p, k)}`).join(', ') },
    h('div', { class: 'st-ring' }, ring, h('div', { class: 'st-mid' }, h('b', null, who), h('small', null, `${p.throws} ${p.throws === 1 ? 'throw' : 'throws'}`))),
    h('figcaption', null, ...STATS_HANDS.map((k) => h('span', { class: 'st-key hand-' + k }, h('i'), h('img', { class: 'wc', src: `art/rps-${k}.png`, alt: '' }), cap(k), h('b', null, statsPart(p, k))))));
}
const statsPart = (p, k) => (p.throws ? Math.round((p[k] / p.throws) * 100) + '%' : statsDash);
// The last few results as a row of dots, oldest on the left.
function statsForm(form, tag = 'div') {
  const me = G.seat, them = other(G.seat), P = firstName(partnerName());
  return h(tag, { class: 'st-form', role: 'img', 'aria-label': 'Last games, oldest first: ' + form.map((w) => (w === me ? 'you' : w === them ? P : 'draw')).join(', ') },
    ...form.map((w) => h('i', { class: w === me ? 'me' : w === them ? 'them' : 'draw' })));
}
// The score through time, one step per finished game: your line and your partner's, drawn in ink with a
// watercolour wash under each. They mirror each other round the middle (level); a ring marks each overtake.
function statsChart(series, pool, label) {
  const me = G.seat, them = other(me), W = 300, H = 120, mid = pool / 2;
  const reach = Math.max(4, ...series.map((p) => Math.abs(p.host - mid))) * 1.15;
  const x = (i) => (series.length > 1 ? (i / (series.length - 1)) * W : W / 2);
  const y = (v) => H / 2 - ((v - mid) / reach) * (H / 2);
  const path = (who) => series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[who]).toFixed(1)}`).join('');
  // the dot sits where the lines cross on the way into the game that changed the lead
  const rings = statsOvertakes(series, pool).map((i) => {
    const a = series[i - 1].host - mid, b = series[i].host - mid, t = a === b ? 1 : statsClamp(a / (a - b));
    return `<path class="st-cross" d="M${(x(i - 1) + t * (x(i) - x(i - 1))).toFixed(1)} ${(H / 2).toFixed(1)}h0"/>`;
  }).join('');
  const svg = svgEl(`<svg class="st-lines" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path class="st-level" d="M0 ${H / 2}H${W}"/>
    <path class="st-wash them" d="${path(them)}"/><path class="st-wash me" d="${path(me)}"/>
    <path class="st-ink them" d="${path(them)}"/><path class="st-ink me" d="${path(me)}"/>${rings}</svg>`);
  const last = statsRound(series[series.length - 1].host, pool), first = series.find((p) => p.at);
  return h('figure', { class: 'st-chart', role: 'img', 'aria-label': `${label}: you ${last[me]}, ${statsWho(them)} ${last[them]} after ${series.length - 1} ${series.length === 2 ? 'game' : 'games'}` },
    h('div', { class: 'st-plot' }, svg, h('span', { class: 'st-level-lbl' }, `level, ${mid}`)),
    h('figcaption', null, h('span', null, first ? `first game, ${statsDate(first.at)}` : 'first game'), h('span', null, 'now')));
}

// A game's painted box lid, a hand for rock, paper, scissors, or the stats pie for everything.
const statsArt = (art) => (art ? h('img', { class: 'st-art' + (art.includes('rps-') ? ' wc hand' : ''), src: art, alt: '' }) : h('span', { class: 'st-art pie', html: STATS_ICON }));

// ---------- the home face: the score, how it moved, and the cards ----------
function statsHome(s, open) {
  const me = G.seat, them = other(me), P = firstName(partnerName()), c = statsCtx(me, P);
  const sc = s.score, gap = sc[me] - sc[them];
  const out = [h('div', { class: 'st-legend' }, h('span', { class: 'me' }, h('i'), 'You'), h('span', { class: 'them' }, h('i'), P))];
  out.push(h('section', { class: 'st-score', 'aria-label': `Points: you ${sc[me]}, ${P} ${sc[them]}, out of ${sc.pool}` },
    h('div', { class: 'me' }, h('small', null, 'You'), h('b', null, sc[me])),
    h('div', { class: 'st-of' }, h('small', null, 'points'), `of ${sc.pool}`),
    h('div', { class: 'them' }, h('small', null, P), h('b', null, sc[them]))),
  h('p', { class: 'st-lead' }, !s.games ? 'All square. Play a game and the points start moving.' : gap > 0 ? `You lead by ${gap}` : gap < 0 ? `${P} leads by ${-gap}` : 'Dead level'));
  if (s.games) {
    const turns = sc.overtakes.length, lastTurn = turns && sc.series[sc.overtakes[turns - 1]];
    out.push(h('h4', { class: 'st-h' }, 'How the score moved'), statsChart(sc.series, sc.pool, 'The score'),
      turns ? h('p', { class: 'stats-foot' }, `The lead has changed hands ${turns === 1 ? 'once' : turns === 2 ? 'twice' : turns + ' times'}. ${statsLeader(statsRound(lastTurn.host, sc.pool)) === me ? 'You' : P} last took it${lastTurn.at ? ' on ' + statsDate(lastTurn.at) : ''}, in ${GAMES[lastTurn.g].name}.`) : '');
  }
  out.push(statsHow(s), h('h4', { class: 'st-h' }, 'Game by game'));

  const card = (key, name, art, pts, line, extra) => h('button', {
    class: 'st-card' + (pts && !pts.n ? ' quiet' : ''), 'data-key': key, onclick: () => open(key),
    'aria-label': `${name}. ${pts ? `Points: you ${pts.me}, ${P} ${pts.them}. ` : ''}${line}. More`,
  }, h('span', { class: 'tape' }), statsArt(art),
  h('span', { class: 'st-card-txt' }, h('b', { class: 'st-name' }, name), h('span', { class: 'st-glance' }, line), extra || null),
  pts ? h('span', { class: 'st-pts' }, h('b', { class: 'me' }, pts.me), h('b', { class: 'them' }, pts.them)) : h('span', { class: 'st-pts' }),
  h('span', { class: 'st-more', html: STATS_MORE }));

  const cards = [card('all', 'Every game', null, null,
    s.games ? `Wins: you ${s.wins[me]}, ${P} ${s.wins[them]}${s.draws ? `, ${s.draws} drawn` : ''}` : 'No finished games yet',
    s.games ? statsForm(s.form, 'span') : null)];
  for (const g of Object.keys(STATS_GAME).filter((k) => GAMES[k])) {
    const n = s.played[g], pts = statsPoints(s.per[g].lead), sp = s.split[g];
    const line = n ? `Won: you ${sp[me]}, ${P} ${sp[them]}${sp.draw ? `, ${sp.draw} drawn` : ''}` : 'Not played yet';
    const extra = n ? STATS_GAME[g].glance(s, c) : '';
    cards.push(card(g, GAMES[g].name, GAMES[g].art, { me: pts[me], them: pts[them], n }, line, extra ? h('span', { class: 'st-glance2' }, extra) : null));
  }
  const tossed = s.rps[me].tosses + s.rps[them].tosses;
  cards.push(card('rps', 'Rock, paper, scissors', 'art/rps-rock.png', null,
    tossed ? `Tosses won: you ${s.rps[me].tosses}, ${P} ${s.rps[them].tosses}` : 'No tosses yet', h('span', { class: 'st-glance2' }, 'Luck, so it scores no points')));
  out.push(h('div', { class: 'st-cards' }, ...cards));
  return out;
}
// "How points work", in plain words, folded away under the score.
function statsHow(s) {
  const n = Object.keys(s.per).length, pool = s.score.pool, win = statsNextWin(0).host;
  return h('details', { class: 'st-how' }, h('summary', null, 'How points work'),
    h('ul', null,
      h('li', null, `Each of the ${n} games is worth 100 points, split between you. Every game starts 50–50, so you both start on ${pool / 2}.`),
      h('li', null, `Win a game and you take points off the other. Between equals that’s about ${Math.round(win)}. The further ahead you already are in that game, the fewer a win gets you, and the more a loss costs, so a long run slows down and whoever’s behind can always catch up.`),
      h('li', null, 'How you won counts too: a convincing win moves up to a quarter more, a close one a quarter less, so a narrow loss costs less. Convincing means few discs in Connect Four, good aim in Battleships, lots of cards left in the other hand in Hues and Word Slam, a wide score and quick answers in Quickfire, a wide score in Word Wheel, and finishing well ahead in Sharp Wits.'),
      h('li', null, 'A draw pulls that game back towards 50–50.'),
      h('li', null, `Your score is your points from all ${n} games, out of ${pool}. Rock, paper, scissors is luck, so it doesn’t score.`),
      h('li', null, 'Nothing is saved: both phones work it out again from every finished game, so they always agree.')));
}

// ---------- one card's full stats ----------
function statsDetail(s, key, back) {
  const me = G.seat, them = other(me), P = firstName(partnerName()), c = statsCtx(me, P);
  const section = (title, ...kids) => h('section', { class: 'stats-sec' }, h('h3', null, title), ...kids);
  const notes = (list) => (list.length ? h('ul', { class: 'st-notes' }, ...list.map((t) => h('li', null, t))) : h('p', { class: 'stats-foot' }, `Not enough games yet to spot any habits. That takes at least ${STATS_MIN}.`));
  const head = (name, art, sub) => h('header', { class: 'st-head' }, statsArt(art), h('div', null, h('h2', null, name), sub ? h('p', null, sub) : null));
  const backBtn = (cls) => h('button', { class: 'st-back ' + cls, onclick: back }, h('span', { html: STATS_BACK }), 'All the stats');
  const tossLine = (t) => STATS_SEATS.every((x) => !t[x].n) ? '' : h('p', { class: 'stats-foot' },
    [me, them].filter((x) => t[x].n).map((x) => `When ${c.lc(x)} won the toss, ${c.lc(x)} won ${t[x].won} of ${t[x].n}.`).join(' '));
  const out = [backBtn('top')];

  if (key === 'all') {
    out.push(head('Every game', null, `${s.games} ${s.games === 1 ? 'game' : 'games'} finished${s.draws ? `, ${s.draws} drawn` : ''}`));
    if (!s.games) out.push(h('p', { class: 'stats-foot' }, 'No finished games yet. Play one and the numbers start here.'));
    else {
      const run = s.streak.seat && s.streak.n > 1 ? `${s.streak.seat === me ? 'You’re' : `${P}’s`} on a roll: ${s.streak.n} wins in a row.` : '';
      const fav = Object.keys(s.played).sort((a, b) => s.played[b] - s.played[a])[0];
      const days = [me, them].map((x) => [x, statsBestDay(s, x)]).filter(([, d]) => d)
        .map(([x, d]) => `${c.pos(x)} best day: ${statsUtcDate(d.at)}, ${d[x]} wins from ${d.n} ${d.n === 1 ? 'game' : 'games'}.`);
      const busiest = Object.values(s.days).sort((a, b) => b.n - a.n)[0];
      out.push(section('Head to head',
        h('div', { class: 'st-hero' }, h('div', { class: 'me' }, h('b', null, s.wins[me]), h('small', null, 'your wins')), h('div', { class: 'them' }, h('b', null, s.wins[them]), h('small', null, `${P}’s wins`))),
        statsSplit(s.wins[me], s.wins[them], s.draws),
        h('h4', null, 'Lately'), statsForm(s.form), run ? h('p', { class: 'stats-foot' }, run) : '',
        statsDuels([['Longest winning run', (x) => s.best[x], statsNum, 'hi']], (x) => x),
        tossLine(s.toss)));
      out.push(section('Days and habits', notes([
        ...statsOverallPatterns(s, c), ...days,
        busiest && busiest.n >= 3 ? `Busiest day: ${statsUtcDate(busiest.at)}, ${busiest.n} games.` : '',
        s.played[fav] ? `Most played: ${GAMES[fav].name}, ${s.played[fav]} ${s.played[fav] === 1 ? 'game' : 'games'}.` : '',
      ].filter(Boolean))));
      out.push(section('The log', h('ol', { class: 'stats-log' }, ...s.log.map((g) => h('li', { class: g.w === me ? 'me' : g.w === them ? 'them' : 'draw' },
        h('small', null, [statsDate(g.at), GAMES[g.g].name].filter(Boolean).join(' · ')),
        h('b', null, g.w === me ? 'You won' : g.w === them ? `${P} won` : 'A draw'),
        g.note ? h('span', null, g.note) : '')))));
    }
  } else if (key === 'rps') {
    const a = s.rps[me], b = s.rps[them];
    out.push(head('Rock, paper, scissors', 'art/rps-rock.png', 'Best of three before every game decides who starts. It’s luck, so it scores no points.'));
    out.push(section('Throws', h('div', { class: 'st-pies' }, statsDonut(a, 'You'), statsDonut(b, P))));
    out.push(section('Tosses', statsDuels([
      ['Tosses won', (r) => r.tosses, statsNum, 'hi'],
      ['Clean 2–0 sweeps', (r) => r.sweeps, statsNum, 'hi'],
      ['Won in a decider', (r) => r.deciders, statsNum],
    ], (x) => s.rps[x])));
    out.push(section('Habits', notes(statsRpsPatterns(s, c))));
  } else {
    const g = key, per = s.per[g], sp = s.split[g] || { host: 0, guest: 0, draw: 0 }, pts = statsPoints(per.lead);
    out.push(head(GAMES[g].name, GAMES[g].art, `Points here: you ${pts[me]}, ${P} ${pts[them]}`));
    if (!s.played[g]) out.push(h('p', { class: 'stats-foot' }, `No finished games of ${GAMES[g].name} yet. Play one and its numbers start here.`));
    else {
      const next = statsNextWin(per.lead), run = per.streak.seat && per.streak.n > 1 ? `${per.streak.seat === me ? 'You’ve' : `${P}’s`} won the last ${per.streak.n}.` : '';
      out.push(section('Head to head', statsSplit(sp[me], sp[them], sp.draw),
        h('h4', null, 'Lately'), statsForm(per.form), run ? h('p', { class: 'stats-foot' }, run) : '', tossLine(per.toss),
        h('p', { class: 'stats-foot' }, `The next win here is worth about ${Math.round(next[me])} to you, ${Math.round(next[them])} to ${P}.`)));
      out.push(section('Records', statsDuels([['Wins', (r) => r.wins, statsNum, 'hi'], ...STATS_GAME[g].rows(s)], (x) => s[g][x])));
      out.push(section('Habits and patterns', notes(STATS_GAME[g].patterns(s, c))));
      if (per.series.length > 2) out.push(section('How the points moved', statsChart(per.series.map((v) => ({ host: v, guest: 100 - v })), 100, `${GAMES[g].name} points`)));
    }
  }
  out.push(backBtn('bottom'));
  return out;
}
