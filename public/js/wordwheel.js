'use strict';
// ================= Word Wheel: nine letters round a wheel, first to five words =================
// Version 2 (new games, `wwVersion: 2`): no rock, paper, scissors. Whoever opens the game picks the wheel
// as the match is written (`wwNewMatch`, from startMatch): match.ww = {by, n}, n an index into WW_WHEELS
// (public/js/wheels.js, built by tools/make_wheels.py with every word each wheel allows). Each phone marks
// itself `here.{seat}` once it reaches the wheel, and the race starts when both are (so reading the rules
// is no head start). Both phones race on the same wheel, each finding words for themselves: both can find
// the same word, and neither sees the other's words (only one star per letter) until both are done. A word
// is claimed by appending match.finds.fNNN = {by, w} in a transaction that checks the latest replay, so a
// quick double send can't count twice. wwState(m) replays the finds in key order: a word counts once per
// player, only if it's in the wheel's list; the first to WW_TO wins, and that never changes. The game then
// stays open: the winner's further words are extras (shown, never scored) and the other plays on until
// they too reach WW_TO or stop. Stopping is a find too, {by, up: true}: before anyone has won it's giving
// up (the other wins, and it's over); after, it's "I'm done" (the loser's ends the game, the winner's only
// stops their extras). The result (table.results) is written as soon as the race is won.
// Version 1 (older games, no wwVersion): the RPS winner spins the wheel, and the first to WW_TO (or a
// give-up) ends everything: nothing after it counts. They replay exactly as they always did.
// There's no middle letter: a word is any four or more of the nine, each as many times as it's on the wheel
// (a swipe can't pick the same letter twice). Wheels from before that (with a middle letter) kept their
// letters and grew their lists, so their finished and saved games replay the same. Wrong words are refused
// on the phone and never written. Hints (from WW_CLUE_AT words, WW_CLUES letters a game) are only on the
// phone that asked, never written. Nothing derived is stored.

const WW_TO = 5;    // words to win
const WW_MIN = 4;   // letters in a word, at least
const WW_CLUE_AT = 3, WW_CLUES = 2; // hints: open once you have three words, two letters a game

// ---------- the wheels ----------
const wwCache = [];
function wwWheel(n) {
  if (!wwCache[n]) {
    const x = WW_WHEELS[n], words = x.words.split(' ');
    wwCache[n] = { n, l: x.l, nine: x.nine.split(' '), words, set: new Set(words) };
  }
  return wwCache[n];
}
// The next wheel at a table: the table's own order of all of them (from its code), from the number
// of Word Wheel games finished there on, passing over wheels this phone has already seen at the table
// (`seen`: games that were quit or replaced never reach the results). So no wheel comes round twice
// until all hundred have.
function wwPick(code, finished, seen = []) {
  const order = WW_WHEELS.map((_, i) => i), rnd = hueRng('ww:' + code);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  for (let k = 0; k < order.length; k++) { const n = order[(finished + k) % order.length]; if (!seen.includes(n)) return n; }
  return order[finished % order.length];
}
// the wheels this phone has played at a table (Pref ww-seen:CODE, a JSON list)
const wwSeen = {
  get(code) { try { const v = JSON.parse(Pref.get('ww-seen:' + code) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
  add(code, n) { const v = this.get(code); if (!v.includes(n)) Pref.set('ww-seen:' + code, JSON.stringify([...v, n].slice(-100))); },
};
const wwNextWheel = () => wwPick(G.code, Object.values((G.table && G.table.results) || {}).filter((r) => r && r.g === 'ww').length, wwSeen.get(G.code));
// What startMatch adds to a new Word Wheel match: version 2, the wheel, picked by whoever opens it. Otto
// is at the wheel from the start (`here`), so the race waits only for you.
const wwNewMatch = () => ({ wwVersion: 2, ww: { by: G.seat, n: wwNextWheel() }, here: isBotTable() ? { [botSeatOf(G.table)]: true } : {} });
// Version 2 has no rock, paper, scissors (the match shell and Otto go straight on to the game).
const wwSkipsRPS = (m) => !!m && m.game === 'ww' && m.wwVersion === 2;
// Has `seat` reached the wheel? Version 2's race waits for both; version 1 had RPS for that.
const wwHere = (m, seat) => m.wwVersion !== 2 || !!(m.here && m.here[seat]);

// ---------- the replay ----------
function wwSetup(m) {
  const w = m && m.ww;
  if (!w || !Number.isInteger(w.n) || !WW_WHEELS[w.n]) return null;
  if (m.wwVersion === 2 ? w.by !== 'host' && w.by !== 'guest' : w.by !== rpsState(m).starter) return null;
  return { by: w.by, n: w.n };
}
// score: the words that count (the winner's stays at WW_TO; their later words are `extras`); atWin: the
// score when the race was won (the result, "5–2"); stopped: who said they're done (or gave up); over: the
// game has ended for both (version 1: as soon as there's a winner).
function wwState(m) {
  const setup = wwSetup(m), v2 = !!setup && m.wwVersion === 2;
  const st = { setup, wheel: setup ? wwWheel(setup.n) : null, finds: [], found: { host: new Set(), guest: new Set() }, score: { host: 0, guest: 0 }, winner: null, gaveUp: null,
    v2, atWin: null, extras: { host: 0, guest: 0 }, stopped: { host: false, guest: false }, over: false };
  if (!setup) return st;
  const won = (seat) => { st.winner = seat; st.atWin = { ...st.score }; };
  for (const key of sortedKeys(m.finds)) {
    if (st.over) break;
    const f = m.finds[key], by = f && (f.by === 'host' || f.by === 'guest') ? f.by : null;
    if (by && f.up === true) {
      if (!st.winner) { st.gaveUp = by; won(other(by)); }
      st.stopped[by] = true;
    } else {
      if (!by || st.stopped[by] || !st.wheel.set.has(f.w) || st.found[by].has(f.w)) continue;
      st.found[by].add(f.w);
      if (st.winner === by) { st.finds.push({ key, by, w: f.w, extra: true }); st.extras[by]++; }
      else {
        st.finds.push({ key, by, w: f.w });
        if (++st.score[by] >= WW_TO && !st.winner) won(by);
      }
    }
    const loser = st.winner && other(st.winner);
    st.over = !!st.winner && (!v2 || st.stopped[loser] || st.score[loser] >= WW_TO);
  }
  return st;
}
// Why `seat` can't claim this word ({k: 'short' | 'letters' | 'plural' | 'word' | 'found'}), or null:
// 'letters' is one the wheel can't make (a letter it hasn't got, or more of one than it has).
// The partner having it doesn't matter: each player finds their own.
function wwRefusal(st, w, seat) {
  const x = st.wheel;
  if (w.length < WW_MIN) return { k: 'short' };
  if (!wwMakes(x.l, w)) return { k: 'letters' };
  if (st.found[seat].has(w)) return { k: 'found' };
  if (!x.set.has(w)) return { k: /[^S]S$/.test(w) && x.set.has(w.slice(0, -1)) ? 'plural' : 'word' };
  return null;
}
// Can these letters make `w`, each used at most as often as it's there?
function wwMakes(letters, w) {
  const left = [...letters];
  for (const ch of w) { const i = left.indexOf(ch); if (i < 0) return false; left.splice(i, 1); }
  return true;
}
// The word a hint is about: the most everyday word (the lists go most common first) of six letters or
// fewer that `seat` hasn't found yet.
const wwClueWord = (st, seat) => st.wheel.words.find((w) => w.length <= 6 && !st.found[seat].has(w)) || null;

// How to play a version 1 game (saved before version 2): the rules it is still played by.
const WW_V1_STEPS = [
  { t: 'Who spins', d: 'Rock, paper, scissors, best of three. The winner spins the wheel: nine letters round a circle. You both get the same wheel.', art: 'art/rps-rock.png' },
  { t: 'Swipe a word', d: 'Put a finger on a letter, slide across the others and let go. Slide back to take off the last letter. Each letter on the wheel goes in a word once: two As on the wheel, two As in the word.' },
  { t: 'What counts', d: 'Any word of four letters or more from the wheel’s letters, in any order. No plurals or names. Every wheel hides a nine-letter word.' },
  { t: 'First to five', d: 'This saved game keeps the old rules: the first to five ends it. Your partner’s words show as stars until then.' },
  { t: 'Stuck?', d: 'Shuffle turns the letters round. Once you have three words, the bulb shows the first letter of a word you haven’t found, then the second: two letters a game. The flag gives up, and your partner wins.' },
];

// ---------- the RPS winner spins (version 1 games saved before the wheel was spun) ----------
function makeWWSpin(box) {
  let m, busy = false;
  const root = h('div', { class: 'qf-setup-wrap' });
  box.append(root);
  async function spin() {
    if (busy || rpsState(m).starter !== G.seat) return;
    busy = true; draw(); Sound.whoosh();
    await chooseOnce(m, 'ww', { by: G.seat, n: wwNextWheel() }, 'The wheel has already been spun.', 'Couldn’t spin the wheel. Try again.');
    busy = false; if (root.isConnected) draw();
  }
  function draw() {
    if (!m) return;
    const { card, mine } = rpsWinnerCard(m, 'ww-spin', 'Before the race', 'Spin the wheel', 'spinning the wheel');
    if (mine) card.append(h('p', { class: 'hand-note' }, 'You won rock, paper, scissors. Spin, and you both get the same nine letters.'),
      h('button', { class: 'btn btn-primary qf-go', disabled: busy, onclick: spin }, 'Spin the wheel'));
    root.replaceChildren(card);
  }
  return { update(nm) { m = nm; draw(); }, relayout() {}, destroy() { root.remove(); } };
}

// ---------- the race ----------
// The wheel is drawn in a 100 × 100 box: nine letters on a circle of radius WW_R, one between each two
// spokes, round a painted hub with nothing on it. A finger picks a letter when it comes within WW_HIT of
// it, close enough to be easy and far enough that a swipe can pass between two letters (or across the
// hub) without picking either.
const WW_N = 9, WW_R = 33, WW_HUB = 11, WW_HIT = 8.5, WW_GRAB = 15;
const WW_STEP = 360 / WW_N;
// place 0 is just right of the top spoke, then clockwise
const wwSpot = (place) => { const a = (place * WW_STEP - 90 + WW_STEP / 2) * Math.PI / 180; return [50 + WW_R * Math.cos(a), 50 + WW_R * Math.sin(a)]; };

function makeWW(box, ctx) {
  const seat = G.seat, opp = other(seat), P = partnerName();
  let m = null, st = null, dead = false, over = false, spinning = false, spun = false, decided = false, hereSent = false;
  let settling = 0;                    // until then the letters are still sliding after a Shuffle: no new swipe
  let seen = -1;                       // finds already announced
  let order = [...Array(WW_N).keys()]; // which letter sits in which place (Shuffle changes it)
  let path = [];                       // letter indexes (0–8) of the word being made: each once
  let drag = null, finger = null, last = null;
  let flash = '', flashTimer = null, wrong = ''; // wrong: a refused word, shown on the tiles while its note is up
  const pending = new Set();           // words sent, not yet back

  // the score, and once the race is won the winner's extras beside it (+2: words just for fun)
  const scoreMe = h('b', null, '0'), scoreThem = h('b', null, '0');
  const extraMe = h('span', { class: 'ww-extra' }), extraThem = h('span', { class: 'ww-extra' });
  const sb = h('div', { class: 'scoreboard paper qf-sb ww-sb' },
    h('div', { class: 'sb-side' }, h('div', { class: 'sb-name' }, 'You'), h('div', { class: 'ww-pts' }, scoreMe, extraMe)),
    h('div', { class: 'sb-mid' }, 'Word Wheel', h('small', null, `first to ${WW_TO}`)),
    h('div', { class: 'sb-side right' }, h('div', { class: 'sb-name' }, P), h('div', { class: 'ww-pts' }, scoreThem, extraThem)));
  const word = h('div', { class: 'rack ww-word', 'aria-live': 'polite' });
  const trail = svgEl('<svg class="ww-trail" viewBox="0 0 100 100" aria-hidden="true"><polyline points=""/></svg>');
  const letters = Array.from({ length: WW_N }, () => h('span', { class: 'ww-l' }));
  const wheel = h('div', { class: 'ww-wheel', role: 'group', 'aria-label': 'The wheel: swipe across the letters' },
    svgEl(`<svg class="ww-lines" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48"/><circle class="hub" cx="50" cy="50" r="${WW_HUB}"/>`
      + Array.from({ length: WW_N }, (_, i) => { const a = (i * WW_STEP - 90) * Math.PI / 180; return `<line x1="${50 + WW_HUB * Math.cos(a)}" y1="${50 + WW_HUB * Math.sin(a)}" x2="${50 + 48 * Math.cos(a)}" y2="${50 + 48 * Math.sin(a)}"/>`; }).join('') + '</svg>'),
    ...letters, trail);
  const shuffleBtn = h('button', { class: 'icon-btn ww-tool ww-shuffle', html: ICON.shuffle, 'aria-label': 'Shuffle the letters', onclick: shuffle });
  const clueBtn = h('button', { class: 'icon-btn ww-tool ww-clue', html: ICON.bulb, 'aria-label': 'A hint', onclick: clue });
  const giveBtn = h('button', { class: 'icon-btn ww-tool ww-give', html: ICON.flag, 'aria-label': 'Give up', onclick: giveUp });
  const status = h('div', { class: 'status-line ww-status', 'aria-live': 'polite' });
  const listMe = h('ol', { class: 'ww-list' }), listThem = h('ol', { class: 'ww-list' });
  const found = h('div', { class: 'paper ww-found' }, h('div', { class: 'tape' }),
    h('div', { class: 'ww-col' }, h('h3', null, 'Yours'), listMe),
    h('div', { class: 'ww-col' }, h('h3', null, `${firstName(P)}’s`), listThem));
  const endArea = h('div', { class: 'end-area' });
  // after the race is won: stop here (the other player's ends the game; the winner's only ends the extras)
  const doneBtn = h('button', { class: 'btn btn-ghost ww-done', onclick: imDone }, 'I’m done');
  const root = h('div', { class: 'ww' }, sb, word, h('div', { class: 'ww-stage' }, wheel, giveBtn, clueBtn, shuffleBtn), status, found, endArea);
  box.append(root);

  const say = (text) => status.replaceChildren(text);
  function note(text, ms = 1800) { flash = text; clearTimeout(flashTimer); flashTimer = setTimeout(() => { flash = wrong = ''; paint(); }, ms); paint(); }
  const letterAt = (i) => st.wheel.l[i];
  const typed = () => path.map(letterAt).join('');
  const spot = (i) => wwSpot(order.indexOf(i));

  // ---- finding letters under a finger ----
  function point(e) {
    const r = wheel.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100];
  }
  function nearest([x, y], grab) {
    let best = null, bd = Infinity;
    for (let i = 0; i < WW_N; i++) {
      const [sx, sy] = spot(i), d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = i; }
    }
    return bd <= (grab ? WW_GRAB : WW_HIT) ? best : null;
  }
  function visit(i) {
    if (i == null) return;
    if (path.length > 1 && path[path.length - 2] === i) { path.pop(); Sound.tap(); } // back onto the last letter: undo
    else if (!path.includes(i)) { path.push(i); Sound.tap(); vibrate(6); }
  }
  // not before the partner is back in a resumed game (one player could otherwise win it alone), nor in a
  // new one before they've reached the wheel (reading the rules is no head start)
  const theyreIn = () => joinedBy(m, opp);
  const bothHere = () => wwHere(m, seat) && wwHere(m, opp);
  const theyreHere = () => wwHere(m, opp);
  const canPlay = () => st && st.setup && !over && !st.stopped[seat] && !spinning && theyreIn() && bothHere() && Date.now() >= settling;
  wheel.addEventListener('pointerdown', (e) => {
    if (!canPlay() || drag != null || e.button > 0) return;
    const p = point(e), i = nearest(p, true);
    if (i == null) return;
    e.preventDefault();
    try { wheel.setPointerCapture(e.pointerId); } catch (err) {}
    drag = e.pointerId; path = []; flash = wrong = ''; finger = last = p;
    visit(i); paint();
  });
  wheel.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag) return;
    const p = point(e);
    // a quick swipe moves far between two events: look along the way too, so no letter is skipped
    const steps = Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / 2);
    for (let s = 1; s <= steps; s++) visit(nearest([last[0] + ((p[0] - last[0]) * s) / steps, last[1] + ((p[1] - last[1]) * s) / steps]));
    finger = last = p;
    paintWheel();
    paintWord();
  });
  const letGo = (e) => {
    if (e.pointerId !== drag) return;
    drag = null; finger = null;
    if (e.type === 'pointercancel') { path = []; paint(); return; }
    submit();
  };
  wheel.addEventListener('pointerup', letGo);
  wheel.addEventListener('pointercancel', letGo);
  // a real keyboard types too (letters on the wheel, Backspace, Enter), but not while typing a chat note,
  // on a button (Enter presses it) or with a sheet open
  const onKey = (e) => {
    if (!canPlay() || drag != null || e.metaKey || e.ctrlKey || e.altKey || !$('#sheet').hidden || e.target.closest?.('input, textarea, button, [contenteditable]')) return;
    if (!path.length && ['Enter', 'Backspace', 'Escape'].includes(e.key)) return;
    if (e.key === 'Enter') submit();
    else if (e.key === 'Backspace') { path.pop(); paint(); }
    else if (e.key === 'Escape') { path = []; paint(); }
    else if (/^[a-z]$/i.test(e.key)) {
      const ch = e.key.toUpperCase(), free = order.find((i) => letterAt(i) === ch && !path.includes(i));
      if (free == null) { shake(word, 5); return; }
      path.push(free); flash = wrong = ''; Sound.tap(); paint();
    } else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // ---- claiming a word ----
  function submit() {
    const w = typed();
    path = [];
    if (!w) { paint(); return; }
    if (w.length === 1) { paint(); return; } // a tap on one letter isn't an attempt
    const no = pending.has(w) ? { k: 'sent' } : wwRefusal(st, w, seat);
    if (!no) { claim(w); return; }
    Sound.lose(); vibrate(20); shake(word, 7);
    wrong = w;
    note(no.k === 'short' ? 'Four letters or more'
      : no.k === 'letters' ? 'Each letter only as often as it’s on the wheel'
      : no.k === 'found' ? `You already have ${w}`
      : no.k === 'plural' ? `No plurals: ${w} doesn’t count`
      : no.k === 'sent' ? `Already sending ${w}…`
      : `${w} isn’t a word here`, 1700);
  }
  async function claim(w) {
    const id = m.id;
    pending.add(w); Sound.ding(); vibrate([8, 30, 8]);
    paint();
    try {
      await Net.timed(FB.fs.runTransaction(async (tx) => {
        const ref = FB.fs.doc(matchPath(id)), snap = await tx.get(ref), latest = snap.data();
        if (!snap.exists) throw Error('This game is no longer available.');
        const s = wwState(latest);
        if (s.over || s.stopped[seat]) throw Error('The game is already over.');
        if (s.found[seat].has(w)) throw Error(`You already have ${w}`);
        tx.update(ref, { ['finds.f' + pad3(Object.keys(latest.finds || {}).length)]: { by: seat, w } });
      }));
    } catch (e) {
      // a word that went stays listed as sending until the snapshot brings it back (update() drops it)
      pending.delete(w);
      if (!dead) { Sound.lose(); note(writeError(e, 'Couldn’t save that word. Try again.'), 2400); }
    }
  }

  // ---- a hint: one more letter of a word you haven't found (this phone only, kept per game) ----
  let hint = { w: null, n: 0, used: 0 };
  const hintKey = () => 'ww-hint:' + m.id;
  const hintOn = () => hint.w && hint.n && !st.found[seat].has(hint.w);
  function clue() {
    if (!canPlay()) return;
    if (st.score[seat] < WW_CLUE_AT) { Sound.lose(); note(`Hints open once you have ${WW_CLUE_AT} words`); return; }
    if (hint.used >= WW_CLUES) { Sound.lose(); note('No hints left this game'); return; }
    if (!hintOn()) hint = { w: wwClueWord(st, seat), n: 0, used: hint.used };
    if (!hint.w) { note('No more words to hint at'); return; }
    hint.n++; hint.used++;
    Pref.set(hintKey(), JSON.stringify(hint));
    Sound.pick(); path = []; flash = wrong = '';
    paint();
  }

  // ---- giving up: the partner wins (written like a word, so both phones end the same way) ----
  function giveUp() {
    if (!canPlay() || st.winner) return;
    openSheet({
      title: 'Give up?', body: `${P} wins this one, ${st.score[opp]}–${st.score[seat]}, and you both see each other’s words.`,
      actions: [{ label: 'Keep going', kind: 'primary' }, { label: 'Give up', kind: 'ghost', onClick: sendGiveUp }],
    });
  }
  const sendGiveUp = () => sendStop(false);
  // ---- I'm done (after the race is won): the same {by, up} as giving up ----
  // The other player's ends the game (after a sheet: it can't be taken back); the winner's just stops their extras.
  function imDone() {
    if (!canPlay() || !st.winner) return;
    if (st.winner === seat) { Sound.tap(); sendStop(true); return; }
    openSheet({
      title: 'Stop here?', body: `${P} won ${st.atWin[opp]}–${st.atWin[seat]}. Stop now, and you both see each other’s words.`,
      actions: [{ label: 'Keep going', kind: 'primary' }, { label: 'I’m done', kind: 'ghost', onClick: () => sendStop(true) }],
    });
  }
  // after: whether the race was already won when this was asked (else it's giving up, and must still be undecided)
  async function sendStop(after) {
    if (!canPlay()) return false;
    const id = m.id;
    try {
      await Net.timed(FB.fs.runTransaction(async (tx) => {
        const ref = FB.fs.doc(matchPath(id)), snap = await tx.get(ref), latest = snap.data();
        if (!snap.exists) throw Error('This game is no longer available.');
        const s = wwState(latest);
        if (s.over || s.stopped[seat]) throw Error('The game is already over.');
        if (!after && s.winner) throw Error('The race is already over.');
        tx.update(ref, { ['finds.f' + pad3(Object.keys(latest.finds || {}).length)]: { by: seat, up: true } });
      }));
      return true;
    } catch (e) { if (!dead) { Sound.lose(); note(writeError(e, after ? 'Couldn’t send that. Try again.' : 'Couldn’t give up. Try again.'), 2400); } return false; }
  }

  // ---- shuffling: the letters swap places (on this phone only) ----
  function shuffle() {
    if (!canPlay()) return;
    Sound.whoosh();
    const next = order.slice();
    do { for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; } }
    while (next.every((v, i) => v === order[i]));
    order = next; path = [];
    settling = Date.now() + 380; setTimeout(() => { if (!dead) paint(); }, 400); // the .35 s slide
    paint();
  }

  // ---- drawing ----
  function paintWheel() {
    letters.forEach((el, i) => {
      const [x, y] = spot(i);
      el.style.left = x + '%'; el.style.top = y + '%';
      el.textContent = bothHere() ? letterAt(i) : ''; // no peeking at the letters while the other is still on their way
      el.classList.toggle('on', path.includes(i));
    });
    // the ink trail: through the letters picked so far, then on to the finger
    const pts = path.map(spot);
    if (finger && pts.length) pts.push(finger);
    trail.firstChild.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
  }
  function paintWord() {
    const w = typed() || wrong;
    word.classList.toggle('empty', !w && !hintOn());
    // nothing typed, a hint out: its first letters, then a blank a letter
    if (!w && hintOn()) { word.replaceChildren(...[...hint.w].map((ch, i) => h('span', { class: 'tile clue' + (i < hint.n ? '' : ' blank') }, i < hint.n ? ch : ''))); return; }
    word.replaceChildren(...(w ? [...w].map((ch) => h('span', { class: 'tile' + (w === wrong ? ' wrong' : '') }, ch)) : [h('span', { class: 'ww-hint' }, 'Swipe across the letters')]));
  }
  function paintLists() {
    const row = (w, cls, key) => h('li', { class: cls, 'data-k': key }, w);
    // the partner's words stay hidden, one star a letter, until the game is over for both;
    // the winner's extras (words after the win, just for fun) are marked as such
    const hidden = (f) => h('li', { class: 'hidden' + (f.extra ? ' extra' : ''), 'data-k': f.key, 'aria-label': `a ${f.w.length}-letter word${f.extra ? ', for fun' : ''}` }, ...[...f.w].map(() => h('i')));
    listMe.replaceChildren(...st.finds.filter((f) => f.by === seat).map((f) => row(f.w, f.extra ? 'extra' : null, f.key)),
      ...[...pending].filter((w) => !st.found[seat].has(w)).map((w) => row(w, 'sending' + (st.winner === seat ? ' extra' : ''))));
    listThem.replaceChildren(...st.finds.filter((f) => f.by === opp).map((f) => (over ? row(f.w, f.extra ? 'extra' : null, f.key) : hidden(f))));
    scoreMe.textContent = st.score[seat]; scoreThem.textContent = st.score[opp];
    extraMe.textContent = st.extras[seat] ? '+' + st.extras[seat] : ''; extraThem.textContent = st.extras[opp] ? '+' + st.extras[opp] : '';
  }
  function paint() {
    if (dead || !st || !st.setup) return;
    paintWheel(); paintLists();
    shuffleBtn.disabled = giveBtn.disabled = clueBtn.disabled = !canPlay();
    giveBtn.hidden = !!st.winner && !over; // once the race is won, I'm done takes its place
    clueBtn.classList.toggle('locked', st.score[seat] < WW_CLUE_AT || hint.used >= WW_CLUES);
    clueBtn.dataset.left = WW_CLUES - hint.used;
    if (over) return;
    if (st.winner && !st.stopped[seat]) { doneBtn.disabled = !canPlay(); if (doneBtn.parentNode !== endArea) endArea.replaceChildren(doneBtn); }
    else if (doneBtn.isConnected) endArea.replaceChildren();
    paintWord();
    say(flash || (spinning ? 'Spinning…' : !theyreIn() ? `Waiting for ${P} to join…` : !theyreHere() ? `Waiting for ${P}…` : path.length ? 'Let go to send it'
      : st.winner === seat ? (st.stopped[seat] ? `Waiting for ${P} to finish…` : `You won! More words are just for fun`)
      : st.winner ? `${firstName(P)} won. Play on to ${WW_TO}!` : 'Four letters or more, each letter once'));
  }

  // ---- what the other phone did ----
  function announce() {
    const fresh = st.finds.slice(Math.max(seen, 0));
    if (seen >= 0) for (const f of fresh) {
      const el = (f.by === seat ? listMe : listThem).querySelector(`[data-k="${f.key}"]`);
      if (f.by === opp) { Sound.pop(); note(f.extra ? `${P} found one for fun` : `${P} found a word`, 2000); }
      (f.by === seat ? scoreMe : scoreThem).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      el && el.classList.add('new');
    }
    seen = st.finds.length;
  }
  // The race is won: the result is written now (it can't change), and in version 2 the game stays open
  // until the other player is done too. quiet: it was already won when this screen opened.
  function decide(quiet) {
    if (decided) return;
    decided = true;
    recordResult(m, st.winner);
    if (quiet || st.over) return;
    path = []; drag = null;
    if (st.winner === seat) { Sound.win(); note(`You win, ${st.atWin[seat]}–${st.atWin[opp]}! ${P} plays on`, 3200); }
    else { Sound.ding(); note(`${P} won, ${st.atWin[opp]}–${st.atWin[seat]}. Keep going!`, 3200); }
  }
  // The game is over for both: everything comes out from under the stars. quiet: it already was when
  // this screen opened, so no end card.
  function finish(quiet) {
    if (over) return;
    over = true; path = []; drag = null;
    const won = st.winner === seat, a = st.atWin[seat], b = st.atWin[opp], nine = st.wheel.nine[0], gave = st.gaveUp;
    // show the nine-letter word on the tiles, and a few more words nobody found
    word.classList.remove('empty');
    word.replaceChildren(...[...nine].map((ch) => h('span', { class: 'tile shown' }, ch)));
    const left = st.wheel.words.filter((w) => !st.found.host.has(w) && !st.found.guest.has(w) && !st.wheel.nine.includes(w)).slice(0, 4);
    say(gave ? (won ? `${P} gave up. You win!` : 'You gave up') : won ? 'You win!' : `${P} wins`);
    found.append(h('p', { class: 'ww-left' }, `The nine-letter word: ${nine}.`, ...(left.length ? [h('br'), `Nobody found ${left.join(', ')}.`] : [])));
    paint();
    endArea.replaceChildren(endBar(m));
    if (quiet) return;
    // what happened after the race was won (version 2): the other's words to the end, the winner's for fun
    const who = (x) => (x === seat ? 'You' : P), loser = other(st.winner), more = st.score[loser] - st.atWin[loser], fun = st.extras[st.winner];
    const after = [more > 0 ? `${who(loser)} found ${more} more after that.` : '', fun ? `${who(st.winner)} found ${fun} more for fun.` : ''].filter(Boolean).join(' ');
    const title = gave ? (won ? `${P} gave up: you win, ${a}–${b}` : `You gave up, ${a}–${b}`) : won ? `You win, ${a}–${b}!` : `${P} wins, ${b}–${a}`;
    endSheetSoon(m, () => dead, gave ? 300 : 900, { title, body: `${after ? after + ' ' : ''}The nine-letter word was ${nine}. The wheel had ${st.wheel.words.length} words.`, good: won });
  }
  async function spinIn() {
    // the wheel spins in on both phones the same way, once per game, then the race is on
    spinning = true; paint();
    Sound.whoosh();
    await settle(wheel.animate([{ transform: 'rotate(-540deg) scale(.6)', opacity: 0 }, { transform: 'rotate(0) scale(1)', opacity: 1 }], { duration: 1300, easing: 'cubic-bezier(.2,.8,.25,1)' }));
    spinning = false;
    if (!dead) { Pref.set('ww-spun:' + m.id, '1'); Sound.pick(); paint(); }
  }
  // this phone is at the wheel; tried again until it lands
  function sendHere() {
    hereSent = true;
    write(matchPath(m.id), { here: { [seat]: true } }).then((ok) => { if (!ok && !dead) setTimeout(() => { if (!dead && !wwHere(m, seat)) sendHere(); }, 2000); });
  }
  // The back button once the race is won but the other is still playing (the match shell asks first).
  function leave() {
    if (!st || !st.winner || over) return false;
    const mine = st.winner === seat;
    openSheet({
      title: 'Leave this game?',
      body: mine ? `${P} is still finding words. Your win is already on the score sheet, but leaving ends the game for ${P} too.`
        : `${P} won ${st.atWin[opp]}–${st.atWin[seat]}. Leaving ends the game here, and you both see each other’s words.`,
      actions: [{ label: 'Keep playing', kind: 'primary' },
        { label: mine ? 'Leave' : 'Stop and leave', kind: 'ink', onClick: async () => { if (mine || await sendStop(true)) { if (isBotTable()) quitBotGame(m); else backToShelf(); } } }],
    });
    return true;
  }

  return {
    update(nm) {
      m = nm;
      const first = !st;
      st = wwState(m);
      if (!st.setup) return;
      if (first) try { const v = JSON.parse(Pref.get(hintKey()) || 'null'); if (v && typeof v.w === 'string') hint = { w: v.w, n: v.n | 0, used: v.used | 0 }; } catch (e) {}
      for (const w of pending) if (st.found[seat].has(w)) pending.delete(w);
      wwSeen.add(G.code, st.setup.n);
      // this phone is at the wheel (version 2's race starts when both are)
      if (!wwHere(m, seat) && !hereSent) sendHere();
      if (!spun && bothHere()) { spun = true; if (!st.finds.length && Pref.get('ww-spun:' + m.id) !== '1') spinIn(); }
      paint();
      announce();
      if (st.winner) decide(first);
      if (st.over) finish(first);
    },
    isOver() { return over; },
    leave,
    relayout() {}, // the wheel is laid out in CSS, in its own units
    destroy() { dead = true; clearTimeout(flashTimer); document.removeEventListener('keydown', onKey); },
  };
}

// ---------------- Otto (bot.js) ----------------
// New games have no rock, paper, scissors (the wheel comes with the match); in an older one, if Otto won it
// he spins the wheel the way the screen does. Then he "finds" a word every so often from the wheel's own
// list (most common first): Easy one every 20–40 s, from the everyday end of the list and no longer than six
// letters; Hard one every 9–20 s, from most of the list. His clock only runs while you're looking at the
// race (as yours does), so a locked phone costs nobody. Once the race is won: if you won, he plays on at his
// pace to five (he never stops early); if he won, he finds 0 to WW_BOT_EXTRAS more for fun, then he's done.
const WW_BOT_GAP = { easy: [20000, 40000], hard: [9000, 20000] };
const WW_BOT_EXTRAS = 3;
const wwBotGap = (level, rng = Math.random) => { const [lo, hi] = WW_BOT_GAP[level === 'hard' ? 'hard' : 'easy']; return lo + (hi - lo) * rng(); };
// The word Otto finds next, one he hasn't got yet (null if none is left), leaning towards the front of the list.
function wwBotWord(st, seat, level = 'hard', rng = Math.random) {
  const all = st.wheel.words, hard = level === 'hard';
  const span = Math.max(10, Math.ceil(all.length * (hard ? 0.75 : 0.4)));
  const fresh = (w) => !st.found[seat].has(w);
  let pool = all.slice(0, span).filter((w) => fresh(w) && (hard || w.length <= 6));
  if (!pool.length) pool = all.filter(fresh);
  if (!pool.length) return null;
  return pool[Math.floor(pool.length * rng() * rng())]; // rng² leans towards the common end
}
function wwBot(ctx) {
  let tick = null, ran = 0, last = 0, due = null, sending = false, extras = null;
  const now = () => (ctx.now ? ctx.now() : Date.now());
  const key = (latest) => 'finds.f' + pad3(Object.keys(latest.finds || {}).length);
  const sent = () => { sending = false; ran = 0; due = wwBotGap(ctx.level, ctx.rng); };
  function step() {
    tick = null;
    const m = ctx.m(); if (!m) return;
    const st = wwState(m), me = ctx.seat;
    if (!st.setup || st.over || st.stopped[me]) return;
    const t = now();
    // a timer late by more than a couple of seconds was a paused page: that time doesn't count
    const on = ctx.ready() && ctx.phase() === 'ww' && wwHere(m, ctx.opp);
    if (on && !sending) ran += Math.min(Math.max(0, t - last), 2000);
    last = t;
    if (due == null) due = wwBotGap(ctx.level, ctx.rng);
    if (extras == null && st.winner === me) extras = Math.floor(ctx.rng() * (WW_BOT_EXTRAS + 1));
    if (on && !sending && st.winner === me && (st.extras[me] >= extras || st.found[me].size >= st.wheel.words.length)) {
      // he won and has had his fun: he's done (the game goes on until you are)
      sending = true;
      ctx.tx((latest) => { const s = wwState(latest); return s.over || s.stopped[me] || s.winner !== me ? null : { [key(latest)]: { by: me, up: true } }; }).then(sent);
      return;
    }
    const w = ran >= due && !sending ? wwBotWord(st, me, ctx.level, ctx.rng) : null;
    if (w) {
      sending = true;
      ctx.tx((latest) => {
        const s = wwState(latest);
        if (s.over || !s.setup || s.stopped[me] || s.found[me].has(w)) return null;
        return { [key(latest)]: { by: me, w } };
      }).then(sent);
    }
    tick = ctx.later(500, step);
  }
  return {
    update(m) {
      const setup = wwSetup(m);
      if (!setup) {
        if (wwSkipsRPS(m) || rpsState(m).starter !== ctx.seat) return;
        ctx.plan('spin', botBetween(ctx.rng, 1500, 2800), () => {
          const latest = ctx.m(); if (!latest || wwSetup(latest)) return;
          ctx.choose('ww', { by: ctx.seat, n: wwNextWheel() });
        });
        return;
      }
      const st = wwState(m);
      if (tick == null && !st.over && !st.stopped[ctx.seat]) { last = now(); tick = ctx.later(500, step); }
    },
    stop() { if (tick != null) ctx.clear(tick); tick = null; },
  };
}
