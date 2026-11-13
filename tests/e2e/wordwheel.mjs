// Word Wheel on two phones against the emulators: no rock, paper, scissors (the wheel comes with the
// game, and the race waits until both phones are at it), both phones get the same wheel, words are made by swiping across the letters (real pointer moves, routed round the rim so
// they don't brush other letters), sliding back takes a letter off, the keyboard can't use a letter
// more often than it's on the wheel, short words, non-words and your own words again are refused
// without being written, the partner's
// words show as stars until the end (and can still be found), the keyboard types too, and the first to
// five wins with the result recorded at once, but the game stays open: the winner's further words are
// extras, the loser plays on to five (still seeing only stars), and only then the end card comes up on
// both phones. Hints open at three words (two letters a game); in a rematch B gives up, and A wins on both
// phones; in another, A wins and says I'm done, then B says I'm done too, and that ends it.
//   run by npm run test:e2e (or: node tests/e2e/wordwheel.mjs with npm start running)
import assert from 'node:assert/strict';
import { twoPhones, URL, sleep, snap as shot, until, setUpTable, junk } from './lib.mjs';
const { browser, a, b, errors } = await twoPhones();
const snap = (p, name) => shot(p, name, 350);
const ok = (msg) => console.log('  ok ' + msg);
const finds = (p) => p.evaluate(() => Object.keys(G.match.finds || {}).length);
const status = (p) => p.locator('.ww-status').innerText();
const wheelOf = (p) => p.evaluate(() => { const w = wwState(G.match).wheel; return { l: w.l, words: [...w.words] }; });
const lettersOn = (p) => p.evaluate(() => [...document.querySelectorAll('.ww-l')].map((el) => el.textContent).sort().join(''));

// Swipes `word` across the wheel: down on its first letter, then to each next one by going out to the
// rim, round it, and back in, so the finger never crosses a letter it doesn't mean. `back` slides onto these letters and back off first (to check undoing).
async function swipe(p, word, { back = '', hold = false } = {}) {
  const g = await p.evaluate((w) => {
    const els = [...document.querySelectorAll('.ww-l')], r = document.querySelector('.ww-wheel').getBoundingClientRect(), used = new Set();
    const at = (ch) => { const i = els.findIndex((el, k) => el.textContent === ch && !used.has(k)); used.add(i); const e = els[i].getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; };
    return { pts: [...w].map(at), cx: r.x + r.width / 2, cy: r.y + r.height / 2, S: r.width };
  }, word + back);
  const { cx, cy, S } = g, rim = S * 0.45;
  const polar = ([x, y]) => [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx)];
  const xy = (rad, ang) => [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
  const go = ([x, y]) => p.mouse.move(x, y, { steps: 3 });
  async function round(from, to) { // along the rim from one angle to another, the short way
    let d = to - from; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(d) / 0.15));
    for (let k = 1; k <= n; k++) await go(xy(rim, from + (d * k) / n));
  }
  async function hop(from, to) {
    const a0 = polar(from)[1], a1 = polar(to)[1];
    await go(xy(rim, a0)); await round(a0, a1); await go(to);
  }
  const pts = g.pts.slice(0, word.length), extra = g.pts.slice(word.length);
  await go(pts[0]); await p.mouse.down();
  for (let k = 1; k < pts.length; k++) await hop(pts[k - 1], pts[k]);
  if (extra.length) { await hop(pts[pts.length - 1], extra[0]); await hop(extra[0], pts[pts.length - 1]); }
  if (!hold) await p.mouse.up();
}
// a word from the wheel this phone's player hasn't found yet, not in `skip`
const fresh = async (p, skip = []) => { const w = await wheelOf(p); const f = await p.evaluate(() => [...wwState(G.match).found[G.seat]]); return w.words.find((x) => !f.includes(x) && !skip.includes(x)); };
const has = (q, seat, w) => until(q, ([s, x]) => wwState(G.match).found[s].has(x), [seat, w]);
async function claim(p, word) {
  const seat = await p.evaluate(() => G.seat);
  await swipe(p, word);
  await Promise.all([a, b].map((q) => has(q, seat, word)));
}
const theirList = (p) => p.locator('.ww-col').nth(1).locator('li');
const raceOn = (p) => until(p, () => document.querySelector('.ww-wheel') && /each letter once/.test(document.querySelector('.ww-status').textContent));
// A opens a new game (from the shelf, or Rematch on the end card), B joins; both read past the how-to
async function newGame(rematch) {
  if (rematch) await a.locator('#sheet').getByRole('button', { name: 'Rematch' }).click();
  else { await a.locator('.gbox.ww').click(); await a.locator('#sheet').getByRole('button', { name: 'Play Word Wheel' }).click(); }
  await b.locator('#sheet').getByRole('button', { name: 'Join' }).click();
  for (const p of [a, b]) { await p.locator('.howto-card').waitFor(); await p.locator('.howto-card').getByRole('button', { name: 'Got it' }).click(); }
  await Promise.all([a, b].map(raceOn));
}

try {
  await Promise.all([a, b].map((p) => p.goto(URL)));
  await setUpTable(a, b);
  assert.equal(await a.locator('.cubby .gbox').count(), 7);
  await snap(a, 'ww-01-shelf');
  ok('Word Wheel is available among the seven games on the shelf');

  // ---- open it: no RPS, the wheel comes with the game, the race waits for both ----
  await a.locator('.gbox.ww').click(); await a.locator('#sheet').getByRole('button', { name: 'Play Word Wheel' }).click();
  await b.locator('#sheet').getByRole('button', { name: 'Join' }).click();
  for (const p of [a, b]) await p.locator('.howto-card').waitFor();
  assert.ok((await a.locator('.howto-card').innerText()).includes('No rock, paper, scissors here'));
  await a.locator('.howto-card').getByRole('button', { name: 'Got it' }).click();
  await until(a, () => document.querySelector('.ww-wheel') && document.querySelector('.ww-status').textContent === 'Waiting for Saharsh…');
  assert.equal(await a.locator('.ww-shuffle').isDisabled(), true, 'nobody plays before both are at the wheel');
  assert.equal((await a.locator('.ww-l').allInnerTexts()).join(''), '', 'and no peeking at the letters meanwhile');
  await snap(a, 'ww-02-waiting');
  await b.locator('.howto-card').getByRole('button', { name: 'Got it' }).click();
  await Promise.all([a, b].map(raceOn));
  const m0 = await a.evaluate(() => ({ v: G.match.wwVersion, rps: Object.keys(G.match.rps || {}).length, by: G.match.ww.by, phases: G.phase }));
  assert.deepEqual(m0, { v: 2, rps: 0, by: 'host', phases: 'ww' }, 'no RPS: whoever opened it picked the wheel');
  assert.equal(await lettersOn(a), await lettersOn(b), 'the same nine letters on both phones');
  const wheel = await wheelOf(a);
  assert.equal(await lettersOn(a), [...wheel.l].sort().join(''));
  assert.equal(await a.locator('.ww-l.mid').count(), 0, 'no middle letter: all nine are on the ring');
  assert.equal(await status(a), 'Four letters or more, each letter once');
  ok(`no RPS: the game came with wheel ${await a.evaluate(() => G.match.ww.n)} (${wheel.l}, ${wheel.words.length} words), and the race waited for both`);

  // ---- refusals: nothing is written ----
  await swipe(a, wheel.l.slice(0, 3));
  assert.equal(await status(a), 'Four letters or more');
  // the keyboard can't use a letter more often than it's on the wheel
  const once = [...wheel.l].find((ch) => wheel.l.indexOf(ch) === wheel.l.lastIndexOf(ch));
  await a.keyboard.type(once.toLowerCase().repeat(2));
  assert.equal(await a.locator('.ww-word .tile').allInnerTexts().then((t) => t.join('')), once, `a second ${once} isn’t on the wheel`);
  await a.keyboard.press('Escape');
  let junkWord = null;
  for (let i = 0; i < 9 && !junkWord; i++) { const w = wheel.l.slice(i) + wheel.l.slice(0, i); for (const n of [4, 5]) if (!wheel.words.includes(w.slice(0, n)) && !/[^S]S$/.test(w.slice(0, n))) { junkWord = w.slice(0, n); break; } }
  await swipe(a, junkWord);
  assert.equal(await status(a), `${junkWord} isn’t a word here`);
  assert.equal(await a.locator('.ww-word .tile.wrong').count(), junkWord.length, 'the refused word stays on the tiles while the note is up');
  await snap(a, 'ww-03-refused');
  assert.equal(await finds(a), 0);
  ok('short words, a letter used too often and non-words are refused and never written');

  // ---- a word by swiping, sliding back over one letter first ----
  const w1 = await fresh(a);
  await swipe(a, w1, { back: [...wheel.l].find((ch) => !w1.includes(ch)) || '', hold: true });
  assert.equal(await a.locator('.ww-word .tile').allInnerTexts().then((t) => t.join('')), w1, 'sliding back took the extra letter off');
  assert.ok((await a.evaluate(() => document.querySelector('.ww-trail polyline').getAttribute('points').split(' ').length)) > w1.length, 'the trail runs on to the finger');
  await snap(a, 'ww-04-swiping');
  await a.mouse.up();
  await Promise.all([a, b].map((q) => has(q, 'host', w1)));
  await theirList(b).first().waitFor();
  assert.equal(await a.locator('.ww-sb .sb-side').first().locator('b').innerText(), '1');
  assert.equal(await b.locator('.ww-sb .sb-side.right b').innerText(), '1');
  assert.equal(await status(b), 'Niramay found a word', 'the word itself isn’t given away');
  assert.equal(await theirList(b).first().locator('i').count(), w1.length, 'one star a letter');
  assert.ok(!(await b.locator('.ww-found').innerText()).includes(w1));
  ok(`A swiped ${w1}: it scores on both phones, and B sees only stars`);
  await a.locator('.ww-clue').click();
  assert.equal(await status(a), 'Hints open once you have 3 words');
  assert.equal(await a.locator('.ww-word .tile.clue').count(), 0);

  // ---- B finds A's word too; again it's refused; B types one on the keyboard ----
  await claim(b, w1);
  assert.equal(await finds(b), 2);
  await swipe(b, w1);
  assert.equal(await status(b), `You already have ${w1}`);
  assert.equal(await finds(b), 2);
  const w2 = await fresh(b);
  await b.keyboard.type(w2.toLowerCase()); await b.keyboard.press('Enter');
  await Promise.all([a, b].map((q) => has(q, 'guest', w2)));
  assert.equal(await theirList(a).count(), 2);
  await snap(b, 'ww-05-found');
  await snap(a, 'ww-05-stars');
  // a small phone: the wheel still fits, with letters at least 44 px across
  await b.setViewportSize({ width: 320, height: 640 });
  await sleep(300);
  const small = await b.evaluate(() => { const w = document.querySelector('.ww-wheel').getBoundingClientRect(), l = document.querySelector('.ww-l').getBoundingClientRect(), f = document.querySelector('.ww-found').getBoundingClientRect(); return { w: w.width, l: l.width, foundTop: f.top, wide: document.documentElement.scrollWidth }; });
  assert.ok(small.l >= 44 && small.wide <= 320 && small.foundTop < 640 - 60, JSON.stringify(small));
  await snap(b, 'ww-05-small');
  await b.setViewportSize({ width: 390, height: 844 });
  ok(`B found ${w1} as well, was refused it a second time, and typed ${w2}`);

  // ---- save, carry on: nobody can play until both are back ----
  const sheetBtn = (p, name) => p.locator('#sheet').getByRole('button', { name, exact: true }).click();
  await a.locator('#bar [aria-label="Back to the shelf"]').click(); await sheetBtn(a, 'Save and quit');
  await b.locator('#sheet .panel', { hasText: 'Niramay saved Word Wheel' }).waitFor({ timeout: 8000 }); await sheetBtn(b, 'OK');
  await a.locator('.gbox.ww .sticker.saved').waitFor({ state: 'visible', timeout: 8000 });
  await a.locator('.gbox.ww').click(); await sheetBtn(a, 'Carry on the saved game');
  await b.locator('#sheet .panel', { hasText: 'Niramay wants to carry on Word Wheel' }).waitFor({ timeout: 8000 });
  await a.locator('.ww-wheel').waitFor();
  assert.equal(await status(a), 'Waiting for Saharsh to join…');
  await swipe(a, await fresh(a));
  await sleep(600);
  assert.equal(await finds(a), 3, 'nothing is written before the partner is back');
  await sheetBtn(b, 'Carry on');
  await Promise.all([a, b].map((p) => until(p, () => /each letter once/.test(document.querySelector('.ww-status')?.textContent || ''))));
  assert.equal(await theirList(b).count(), 1, 'the saved finds are back');
  ok('a saved game carries on, and can’t be played until both are back');

  // ---- A gets to three, takes both hints, then races to five ----
  for (let k = 0; k < 2; k++) await claim(a, await fresh(a));
  const clueWord = await a.evaluate(() => wwClueWord(wwState(G.match), G.seat));
  const clueTiles = () => a.locator('.ww-word .tile.clue').evaluateAll((els) => els.map((el) => (el.classList.contains('blank') ? '_' : el.textContent)).join(''));
  await a.locator('.ww-clue').click();
  assert.equal(await clueTiles(), clueWord[0] + '_'.repeat(clueWord.length - 1));
  await a.locator('.ww-clue').click();
  assert.equal(await clueTiles(), clueWord.slice(0, 2) + '_'.repeat(clueWord.length - 2));
  await snap(a, 'ww-06-hint');
  await a.locator('.ww-clue').click();
  assert.equal(await status(a), 'No hints left this game');
  ok(`at three words the bulb gave ${clueWord.slice(0, 2)}… (${clueWord}), two letters and no more`);
  await claim(a, clueWord);
  assert.equal(await a.locator('.ww-word .tile.clue').count(), 0, 'the hint goes once its word is found');
  await claim(a, await fresh(a));
  // A has five: the result is recorded at once, but the game stays open for B
  await until(a, () => G.table.results[G.matchId] && G.table.results[G.matchId].w === 'host');
  await until(b, () => /Niramay won, 5–2/.test(document.querySelector('.ww-status').textContent));
  await sleep(1200);
  assert.equal(await a.locator('#sheet').isHidden(), true, 'no end card yet');
  assert.equal(await b.locator('#sheet').isHidden(), true);
  await until(a, () => document.querySelector('.ww-status').textContent === 'You won! More words are just for fun', null, 6000);
  await until(b, () => document.querySelector('.ww-status').textContent === 'Niramay won. Play on to 5!', null, 6000);
  assert.ok(await b.locator('.ww-done').isVisible() && await a.locator('.ww-done').isVisible(), 'I’m done on both phones');
  assert.equal(await b.locator('.ww-give').isHidden(), true, 'the flag makes way for it');
  assert.equal(await theirList(b).count(), 5); assert.equal(await theirList(b).locator('li:not(.hidden)').count(), 0, 'B still sees only stars');
  assert.ok(!(await b.locator('.ww-found').innerText()).includes(clueWord));
  // A finds one more, for fun: it doesn't score, and B sees it as a star marked extra
  const fun = await fresh(a);
  await claim(a, fun);
  assert.equal(await a.locator('.ww-col').first().locator('li.extra').innerText(), fun);
  assert.equal(await a.locator('.ww-sb .sb-side').first().locator('b').innerText(), '5');
  assert.equal(await a.locator('.ww-sb .ww-extra').first().innerText(), '+1');
  await until(b, () => document.querySelectorAll('.ww-col:nth-child(3) li.hidden.extra').length === 1);
  assert.equal(await b.locator('.ww-sb .sb-side.right b').innerText(), '5');
  await snap(a, 'ww-07-extra');
  // B plays on: three more words make five, and only then is it over
  for (let k = 0; k < 2; k++) await claim(b, await fresh(b));
  assert.equal(await b.locator('.ww-sb .sb-side').first().locator('b').innerText(), '4');
  await snap(b, 'ww-07-playing-on');
  await claim(b, await fresh(b));
  await a.locator('#sheet .panel').waitFor({ timeout: 8000 }); await b.locator('#sheet .panel').waitFor({ timeout: 8000 });
  const endA = await a.locator('#sheet').innerText(), endB = await b.locator('#sheet').innerText();
  assert.ok(endA.includes('You win, 5–2!'), endA);
  assert.ok(endA.includes('Saharsh found 3 more after that. You found 1 more for fun.'), endA);
  assert.ok(endB.includes('Niramay wins, 5–2'), endB);
  assert.ok(endA.includes('nine-letter word was'));
  assert.equal(await a.evaluate(() => G.table.results[G.matchId].w), 'host', 'the result didn’t change');
  // the game over, the words come out from under the stars
  assert.equal(await theirList(a).locator('i').count(), 0);
  assert.ok((await a.locator('.ww-col').nth(1).innerText()).includes(w2));
  assert.equal(await theirList(b).locator('i').count(), 0);
  assert.ok((await b.locator('.ww-col').nth(1).innerText()).includes(clueWord));
  assert.ok((await b.locator('.ww-col').nth(1).innerText()).includes(fun));
  await snap(b, 'ww-08-end');
  for (const p of [a, b]) assert.equal(await junk(p), null);
  ok('first to five wins and is recorded; B played on to five behind stars while A found one for fun; then the end card');

  // ---- a rematch: B gives up ----
  const first = await a.evaluate(() => G.matchId);
  await newGame(true);
  await claim(a, await fresh(a));
  await b.locator('.ww-give').click();
  await b.locator('#sheet').getByRole('button', { name: 'Keep going' }).click();
  await sleep(300);
  assert.equal(await b.evaluate(() => wwState(G.match).winner), null, 'Keep going keeps going');
  await b.locator('.ww-give').click();
  await b.locator('#sheet').getByRole('button', { name: 'Give up', exact: true }).click();
  await a.locator('#sheet .panel', { hasText: 'Saharsh gave up: you win, 1–0' }).waitFor({ timeout: 8000 });
  await b.locator('#sheet .panel', { hasText: 'You gave up, 0–1' }).waitFor({ timeout: 8000 });
  await until(a, (f) => G.matchId !== f && G.table.results[G.matchId] && G.table.results[G.matchId].w === 'host', first);
  assert.equal(await b.locator('.ww-status').innerText(), 'You gave up');
  await snap(b, 'ww-09-gave-up');
  for (const p of [a, b]) assert.equal(await junk(p), null);
  ok('B gave up the rematch: A wins on both phones at once, and it is recorded');

  // ---- another: A wins and says I'm done; B tries to leave, then says I'm done too ----
  const second = await a.evaluate(() => G.matchId);
  await newGame(true);
  await until(a, (s) => G.matchId !== s, second);
  for (let k = 0; k < 4; k++) await claim(a, await fresh(a));
  await claim(b, await fresh(b));
  await claim(a, await fresh(a));
  await until(a, () => G.table.results[G.matchId]?.w === 'host');
  await a.locator('.ww-done').click();
  await until(a, () => wwState(G.match).stopped[G.seat]);
  await until(a, () => document.querySelector('.ww-status').textContent === 'Waiting for Saharsh to finish…', null, 6000);
  assert.equal(await a.locator('.ww-done').count(), 0);
  assert.equal(await a.locator('.ww-shuffle').isDisabled(), true, 'done means done: no more extras');
  assert.equal(await b.evaluate(() => wwState(G.match).over), false, 'B still plays on');
  await claim(b, await fresh(b));
  await snap(a, 'ww-10-waiting');
  // the back button asks first, in Word Wheel's own words
  await b.locator('#bar [aria-label="Back to the shelf"]').click();
  await b.locator('#sheet .panel', { hasText: 'Niramay won 5–1' }).waitFor();
  await snap(b, 'ww-10-leave');
  await b.locator('#sheet').getByRole('button', { name: 'Keep playing' }).click();
  await sleep(300);
  await b.locator('.ww-done').click();
  await b.locator('#sheet .panel', { hasText: 'Stop here?' }).waitFor();
  await b.locator('#sheet').getByRole('button', { name: 'I’m done', exact: true }).click();
  await a.locator('#sheet .panel', { hasText: 'You win, 5–1!' }).waitFor({ timeout: 8000 });
  await b.locator('#sheet .panel', { hasText: 'Niramay wins, 5–1' }).waitFor({ timeout: 8000 });
  assert.ok((await b.locator('#sheet').innerText()).includes('You found 1 more after that.'));
  assert.equal(await theirList(b).locator('i').count(), 0, 'both lists are out');
  assert.equal(await b.evaluate(() => wwState(G.match).score.guest), 2);
  await a.locator('#sheet').getByRole('button', { name: 'Back to the shelf' }).click();
  await snap(a, 'ww-11-shelf');
  for (const p of [a, b]) assert.equal(await junk(p), null);
  ok('A won and said I’m done (no more extras); B played on, then said I’m done: the end card on both');
  assert.deepEqual(errors, []);
  ok('no browser errors');
} catch (e) {
  await snap(a, 'ww-ERR-a').catch(() => {}); await snap(b, 'ww-ERR-b').catch(() => {});
  console.error(await a.evaluate(() => G.match && JSON.stringify({ ww: G.match.ww, finds: G.match.finds })).catch(() => ''));
  console.error(errors);
  throw e;
} finally { await browser.close(); }
