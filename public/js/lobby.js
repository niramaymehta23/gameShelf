'use strict';
// ================= lobby screens =================
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const codeTile = (c) => h('span', { class: 'tile' }, c);
const randCode = () => Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');

function tableHistoryList() {
  const list = h('div', { class: 'table-history-list' });
  const draw = () => {
    const rows = TableHistory.list();
    list.replaceChildren(...(rows.length ? rows.map(row => {
      const rejoin = h('button', { class: 'btn btn-ink', onclick: () => TableHistory.rejoin(row, rejoin), 'aria-label': 'Rejoin table ' + row.code }, 'Rejoin');
      return h('div', { class: 'table-history-row' },
        h('div', null, h('b', null, row.me + (row.partner ? ' & ' + row.partner : ' · waiting for a partner')),
          h('span', { class: 'script' }, row.code), h('small', null, 'Last visited ' + new Date(row.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))),
        rejoin, h('button', { class: 'history-remove', 'aria-label': 'Remove ' + row.code + ' from history', onclick: () => { TableHistory.forget(row.code); draw(); } }, 'Remove'));
    }) : [h('p', { class: 'muted' }, 'Tables you visit on this device will appear here.')]));
  };
  draw(); return list;
}
function showRename() {
  const now = myName();
  const input = h('input', { id: 'renameInput', type: 'text', maxlength: '16', placeholder: 'your name', autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'done', value: now });
  const save = h('button', { class: 'btn btn-primary', type: 'submit', disabled: true }, 'Save');
  const name = () => input.value.trim();
  input.addEventListener('input', () => { save.disabled = !name() || name() === now; });
  const form = h('form', { class: 'rename-form', onsubmit: async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const n = name(); save.disabled = true; closeSheet();
    if (await renameSeat(n)) toast(`You’re ${n} at this table now`);
  } }, h('label', { class: 'name-tag', for: 'renameInput' }, h('span', null, 'Hello, my name is'), input), save);
  openSheet({ title: 'Change your name', sub: isBotTable() ? null : `${partnerName()} will see the new one`, body: form, actions: [{ label: 'Keep it', kind: 'ghost' }] });
  setTimeout(() => { input.focus(); input.select(); }, 60);
}
function showTableHistory() {
  openSheet({ title: 'Your recent tables', body: tableHistoryList(), sub: 'Saved on this device', actions: [{ label: 'Back', kind: 'ghost' }] });
}

Screens.loading = () => ({
  cls: 'waiting',
  mount(el) {
    el.append(h('div', { class: 'chair' }, h('span', { class: 'pulse-dots' }, h('i'), h('i'), h('i')), 'Setting the table'));
  },
});

Screens.missing = () => ({
  cls: 'waiting',
  mount(el) {
    el.append(
      h('div', { class: 'display h2' }, 'This table has been cleared'),
      h('p', { class: 'muted' }, `Table ${G.code} no longer exists. Set up a new one or join with a fresh code.`),
      h('button', { class: 'btn btn-primary', onclick: () => { closeTable(); route(); } }, 'Back to the start'),
    );
  },
});

Screens.landing = () => {
  let mode = G.pendingJoin ? 'join' : 'start';
  let el;
  const S = {
    cls: 'landing',
    mount(e) { el = e; draw(); },
  };
  function nameField() {
    const input = h('input', { id: 'nameInput', type: 'text', maxlength: '16', placeholder: 'your name', autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'done', value: G.name || '' });
    input.addEventListener('input', () => { G.name = input.value.trim(); Pref.set('name', G.name); refreshButtons(); });
    return h('label', { class: 'name-tag', for: 'nameInput' }, h('span', null, 'Hello, my name is'), input);
  }
  function refreshButtons() {
    el.querySelectorAll('[data-needs-name]').forEach((b) => { b.disabled = !G.name; });
    const go = el.querySelector('#joinGo'), code = el.querySelector('#codeInput');
    if (go && !go.dataset.busy) go.disabled = !G.name || code.value.length !== 4;
  }
  function draw() {
    el.replaceChildren();
    const hero = h('div', { class: 'paper hero-card' },
      h('div', { class: 'tape', style: 'top:-12px;left:50%;margin-left:-44px;transform:rotate(3deg)' }),
      h('img', { class: 'wc', src: 'art/hero.png', alt: '' }),
      h('h1', { class: 'display h1', style: 'margin:0' }, 'Our Game Shelf'),
      h('p', null, 'Board games for two, played on two phones, wherever you both are.'),
    );
    const card = h('div', { class: 'paper form-card' }, h('div', { class: 'tape sage', style: 'top:-11px;right:26px;width:70px;transform:rotate(-5deg)' }));
    if (mode === 'start') {
      card.append(
        nameField(),
        h('div', { class: 'stack' },
          h('button', { class: 'btn btn-primary', 'data-needs-name': '', onclick: create }, 'Set up a table'),
          h('button', { class: 'btn btn-ink', 'data-needs-name': '', onclick: () => { Sound.tap(); mode = 'join'; draw(); } }, 'Join with a code'),
          h('button', { class: 'btn btn-ghost', 'data-needs-name': '', onclick: (e) => create(e, true) }, `Play ${BOT.name}, the bot`),
        ),
      );
    } else {
      const err = h('div', { class: 'form-error', id: 'joinErr' });
      const tiles = [0, 1, 2, 3].map(() => h('span', { class: 'tile empty' }));
      const input = h('input', { id: 'codeInput', 'aria-label': 'Four-letter table code', maxlength: '4', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', inputmode: 'text', enterkeyhint: 'go' });
      let last = '';
      const paint = () => {
        const v = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
        if (input.value !== v) input.value = v;
        tiles.forEach((t, i) => {
          const ch = v[i] || '';
          if (ch && ch !== last[i]) { t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); }
          t.textContent = ch;
          t.classList.toggle('empty', !ch);
          t.classList.toggle('cursor', i === v.length && document.activeElement === input);
        });
        last = v;
        go.disabled = v.length < 4 || !G.name;
        err.textContent = '';
      };
      const go = h('button', { id: 'joinGo', class: 'btn btn-primary', onclick: () => join(input.value, err, go) }, 'Sit down');
      input.addEventListener('input', () => { Sound.tap(); paint(); if (input.value.length === 4 && G.name) join(input.value, err, go); });
      input.addEventListener('focus', paint); input.addEventListener('blur', paint);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.length === 4) join(input.value, err, go); });
      if (G.pendingJoin) { input.value = G.pendingJoin; G.pendingJoin = null; }
      card.append(
        nameField(),
        h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
          h('label', { class: 'code-label', for: 'codeInput' }, 'Table code'),
          h('div', { class: 'code-entry' }, h('div', { class: 'rack' }, ...tiles), input)),
        err, go,
      );
      setTimeout(() => { paint(); }, 0);
    }
    el.append(hero, card);
    if (mode === 'start' && TableHistory.list().length) el.append(h('div', { class: 'paper table-history' }, h('div', { class: 'tape sage' }), h('h2', { class: 'display' }, 'Your recent tables'), h('p', { class: 'muted' }, 'Codes and players saved on this device.'), tableHistoryList()));
    if (mode === 'join') el.append(h('button', { class: 'back-link', onclick: () => { mode = 'start'; draw(); } }, '← I’m setting up the table'));
    else el.append(h('p', { class: 'hand-note', style: 'margin-top:auto' }, 'One of you sets up a table and shares the four-letter code. The other joins with it.'));
    refreshButtons();
  }
  // solo: a table of your own with Otto in the other seat (bot.js)
  async function create(e, solo = false) {
    const btn = e.currentTarget; btn.disabled = true; Sound.pick();
    try {
      for (let i = 0; i < 6; i++) {
        const code = randCode();
        const s = await Net.doc('tables/' + code).get();
        if (s.exists) continue;
        const ok = await write('tables/' + code, { code, created: Date.now(), host: { dev: G.dev, name: G.name }, guest: solo ? { ...BOT } : null, current: null, results: {} }, { set: true });
        if (ok) openTable(code);
        else btn.disabled = false;
        return;
      }
      toast('Couldn’t find a free code. Try again.'); btn.disabled = false;
    } catch (err) { btn.disabled = false; toast('Couldn’t set up a table. Check your connection.'); }
  }
  async function join(raw, err, btn) {
    const code = String(raw || '').toUpperCase();
    if (code.length !== 4 || btn.dataset.busy) return;
    btn.dataset.busy = '1'; btn.disabled = true;
    try {
      const s = await Net.doc('tables/' + code).get();
      if (!s.exists) { err.textContent = `No table called ${code}. Check the letters and try again.`; Sound.lose(); return; }
      Sound.pick();
      openTable(code, { joining: true });
    } catch (e2) { err.textContent = 'Couldn’t reach the table. Check your connection.'; }
    finally { delete btn.dataset.busy; btn.disabled = false; }
  }
  return S;
};

Screens.seat = () => {
  let el;
  return {
    cls: 'waiting',
    mount(e) { el = e; },
    update() { draw(); },
    onPeers() { draw(); },
  };
  function draw() {
    const t = G.table; if (!t) return;
    el.replaceChildren(
      h('div', { class: 'display h2' }, 'This table is full'),
      h('p', { class: 'muted', style: 'margin:0' }, 'Two people are already sitting here. If one of them is you on this phone, take your seat back.'),
      ...['host', 'guest'].filter((s) => t[s] && !t[s].bot).map((s) => {
        const busy = Live.seatOnline(s);
        return h('button', {
          class: 'btn btn-felt', disabled: busy || null,
          onclick: () => { G.claimed = true; write(tablePath(), { [s]: { dev: G.dev, name: t[s].name } }); },
        }, busy ? `${t[s].name} is playing right now` : `I’m ${t[s].name}`);
      }),
      h('button', { class: 'back-link', onclick: () => { closeTable(); route(); } }, 'Leave this table'),
    );
  }
};

Screens.waiting = () => ({
  cls: 'waiting',
  mount(el) {
    const code = G.code;
    const link = `${location.origin}/?join=${code}`;
    const copyBtn = h('button', { class: 'btn btn-primary', onclick: async () => {
      Sound.tap();
      if (navigator.share) {
        try { await navigator.share({ title: 'Our Game Shelf', text: `Come play! Our table code is ${code}.`, url: link }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
      catch (e) { toast(`Your code is ${code.split('').join(' ')}`); }
    } }, 'Send an invite');
    el.append(
      h('div', { class: 'paper code-card' },
        h('div', { class: 'tape', style: 'top:-12px;left:30px;transform:rotate(-6deg)' }),
        h('div', { class: 'tape rose', style: 'top:-12px;right:30px;width:64px;transform:rotate(5deg)' }),
        h('span', { class: 'eyebrow' }, 'Your table is ready'),
        h('div', { class: 'display h2' }, 'Here’s your code'),
        h('div', { class: 'rack', 'aria-label': 'Table code ' + code.split('').join(' ') }, ...code.split('').map(codeTile)),
        h('p', { class: 'script' }, 'Send your partner the invite. It opens this page with the code already filled in.'),
        h('img', { class: 'wc sprig', src: 'art/sprig-b.png', alt: '' }),
      ),
      h('div', { class: 'chair' }, h('span', { class: 'pulse-dots' }, h('i'), h('i'), h('i')), 'Saving them a seat'),
      h('div', { class: 'stack', style: 'margin-top:auto' },
        copyBtn,
        h('button', { class: 'btn btn-ghost', onclick: () => openSheet({
          title: 'Clear this table?', body: 'The code will stop working.',
          actions: [
            { label: 'Clear the table', kind: 'ink', onClick: async () => { const c = G.code; closeTable(); route(); try { await Net.doc('tables/' + c).delete(); } catch (e) {} } },
            { label: 'Keep waiting', kind: 'ghost' },
          ],
        }) }, 'Cancel'),
      ),
    );
  },
});

// ---------------- shelf ----------------
const GAMES = {
  c4: {
    name: 'Connect Four', cls: 'c4', art: 'art/box-c4.png',
    starter: { line: (me, P) => (me ? 'You’re red, and red drops first.' : `You’re yellow. ${P} is red and drops first.`), go: 'To the board' },
    howTo: [
      { t: 'Who goes first', d: 'Rock, paper, scissors, best of three. The winner is red and drops first.', art: 'art/rps-rock.png' },
      { t: 'Drop a disc', d: 'Drag along the top of the board and let go, or tap a column. It falls to the lowest space.', art: 'art/disc-red.png' },
      { t: 'Four in a row wins', d: 'Across, down or diagonally. Block your partner’s lines while you build yours.', art: 'art/disc-yellow.png' },
    ],
  },
  bs: {
    name: 'Battleships', cls: 'bs', art: 'art/box-bs.png',
    starter: { line: (me, P) => (me ? 'Hide your fleet, then you fire the first shot.' : `Hide your fleet, then ${P} fires the first shot.`), go: 'Place my ships' },
    howTo: [
      { t: 'Who goes first', d: 'Rock, paper, scissors, best of three. The winner fires first.', art: 'art/rps-rock.png' },
      { t: 'Hide your fleet', d: 'Drag your five ships onto your chart. Pick one and press Turn, or Shuffle them all. Your partner can’t see them.', art: 'art/box-bs.png' },
      { t: 'Fire', d: 'Tap a square in their waters, then tap it again or press Fire.' },
      { t: 'A hit goes again', d: 'A hit burns and earns another shot. A miss plants a white flag and passes the turn. Sink every ship to win.' },
    ],
  },
  hu: {
    name: 'Hues', cls: 'hu', art: 'art/box-hu.png',
    starter: { line: (me, P) => (me ? 'Seven cards each, and you play the first one.' : `Seven cards each, and ${P} plays the first one.`), go: 'Deal the cards' },
    howTo: [
      { t: 'Who goes first', d: 'Rock, paper, scissors, best of three. The winner plays the first card. You each get seven.', art: 'art/rps-rock.png' },
      { t: 'Match the pile', d: 'Play a card in the colour on the pile, or with the same number or symbol. Drag it onto the pile, or tap it twice. Got two of the same number? Tap both, then the pile, to put them down together.', art: 'art/hue-orange.png' },
      { t: 'Stuck?', d: 'Draw a card. If it fits you can play it straight away; if not, keep it and it’s your partner’s turn.' },
      { t: 'The specials', d: 'Again: go again. Blend: pick the colour. Trade: swap hands, then pick the colour. Splash +2 and Flood +4 (pick the colour) stack: +2 on +2, a Flood on anything, or a +2 in the colour a Flood picked. Whoever can’t stack picks up the lot, then plays or passes.', art: 'art/hue-wild.png' },
      { t: 'Hues!', d: 'Down to one card? Tap Hues! on that turn. Forget, and your partner can tap Call out before their turn ends: you pick up two.' },
      { t: 'Empty your hand to win', d: 'If your last card starts a +2 or +4 chain, it has to finish first, and your partner still gets the turn they’re owed.' },
    ],
  },
  qf: {
    name: 'Quickfire', cls: 'qf', art: 'art/box-qf.png',
    starter: { line: (me, P) => (me ? 'You set up the race: Words, Sums or both.' : `${P} sets up the race: Words, Sums or both.`), go: 'On your marks' },
    howTo: [
      { t: 'Who sets it up', d: 'Rock, paper, scissors, best of three. The winner picks Mixed (first to 10), Words or Sums (first to 5), the word length, first or last letter, and add, subtract or multiply. That stays for the whole game.', art: 'art/rps-rock.png' },
      { t: 'Words', d: 'You each pick a letter in secret: the winner’s goes on their end of the word, yours on the other. Then S _ _ _ T appears. Type the middle letters of any real word.' },
      { t: 'Sums', d: 'You each pick a number in secret (1–100, or 0–30 to multiply). Then 67 − 24 = ? appears, always bigger minus smaller. Type the answer on the keypad: it goes as soon as it has enough digits. Wrong? It clears, so try again straight away.' },
      { t: 'Fair timing', d: 'Each phone times you from the moment the puzzle appears on your screen, so a slow connection doesn’t cost you. The quickest right answer takes the round.' },
      { t: 'Stuck?', d: 'Give up, and your partner can take their time. If you both give up, nobody scores. Letters no everyday word fits are dealt again.' },
    ],
  },
  ww: {
    name: 'Word Wheel', cls: 'ww', art: 'art/box-ww.png',
    starter: { line: (me, P) => (me ? 'You spin the wheel, then you both race.' : `${P} spins the wheel, then you both race.`), go: 'To the wheel' },
    howTo: [
      { t: 'Nine letters', d: 'No rock, paper, scissors here: the wheel spins in once you’re both at it. Nine letters round a circle, the same on both phones.', art: 'art/box-ww.png' },
      { t: 'Swipe a word', d: 'Put a finger on a letter, slide across the others and let go. Slide back to take off the last letter. Each letter on the wheel goes in a word once: two As on the wheel, two As in the word.' },
      { t: 'What counts', d: 'Any word of four letters or more from the wheel’s letters, in any order. No plurals or names. Every wheel hides a nine-letter word.' },
      { t: 'First to five wins', d: 'You each find your own words, and you can both find the same one. Your partner’s words show as stars until you’re both done.' },
      { t: 'Then play on', d: 'The game stays open. The winner can find more just for fun: they don’t change the result. The other plays on to five, or taps I’m done. Then you both see every word.' },
      { t: 'Stuck?', d: 'Shuffle turns the letters round. Once you have three words, the bulb shows the first letter of a word you haven’t found, then the second: two letters a game. Before anyone has five, the flag gives up, and your partner wins.' },
    ],
  },
  sl: {
    name: 'Word Slam', cls: 'sl', art: 'art/box-sl.png',
    starter: { line: (me, P) => (me ? 'Ten cards each. You make the first play.' : `Ten cards each. ${P} makes the first play.`), go: 'Deal the cards' },
    howTo: [
      { t: 'Ten cards. Four letters.', d: 'Rock, paper, scissors, best of three. The winner makes the opening play. Then both of you race: play whenever you spot a word, even several cards in a row.', art: 'art/rps-rock.png' },
      { t: 'Drag, drop, new word', d: 'Drag a card onto a letter, or tap your card then its position. Change just one letter to make a real four-letter word. You can reuse earlier words.', art: 'art/box-sl.png' },
      { t: 'Two sides to every card', d: 'Tap a card, then Flip to use its other letter. A blank can be any letter. Words are checked with the same built-in dictionary as Quickfire; plurals count.', art: 'art/box-sl.png' },
      { t: 'Empty your hand to win', d: 'First to play all ten cards wins. Tap Stuck only when neither side of any card can make a word. When both are stuck, a new playable word appears. Keep your remaining cards and race on.', art: 'art/box-sl.png' },
    ],
  },
  sw: {
    name: 'Sharp Wits', cls: 'sw', art: 'art/box-sw.png',
    starter: { line: (me, P) => (me ? 'You pick the game, then you both race.' : `${P} picks the game, then you both race.`), go: 'To the games' },
    howTo: [
      { t: 'Who picks', d: 'Rock, paper, scissors, best of three. The winner picks one of eight quick games, and you both play it at once, each on your own phone.', art: 'art/rps-rock.png' },
      { t: 'Spot the Difference', d: 'Two pictures, one above the other. One thing in them is different: another emoji, or turned, flipped or resized. Tap it in either picture. Ten pairs of pictures; the last four hide two differences.', art: 'art/box-sw.png' },
      { t: 'Follow the Dots', d: 'The dots light up one at a time. Then tap them in the same order. Three to start, one more each level, ten at level 8. A wrong tap adds a second to your time and shows you the level again. The clock only runs while you tap.' },
      { t: 'True Colours', d: 'A colour word painted in another colour. Tap the colour of the paint, not what the word says. Twenty cards.' },
      { t: 'Number Hunt', d: '1 to 25, jumbled on a grid. Tap them in order, as fast as you can.' },
      { t: 'Odd Shade', d: 'A grid of painted squares, all one colour but one. Tap the odd shade. Fifteen grids, each bigger and closer in colour than the last.' },
      { t: 'Pairs', d: 'Sixteen cards face down. Turn two: a pair stays up, two different ones turn back. Find all eight pairs.' },
      { t: 'Which Way', d: 'A row of five arrows. Tap the way the middle one points, whatever the others point. Twenty rows.' },
      { t: 'Memory Grid', d: 'Some squares on a grid light up all at once, for a moment. Tap the ones that lit, in any order. Three to start, ten at level 8. A wrong square adds a second and lights the level again.' },
      { t: 'Fair timing', d: 'Each phone times you on its own clock from its own Go, so a slow connection costs nobody. A wrong tap holds you up for a moment. Whoever gets further wins; for the same, the quicker. The flag gives up.' },
    ],
  },
};

// ---------------- how to play ----------------
// The same steps show before every new game, behind the ? in a game, and on the shelf.
function howToList(key) {
  let steps = key === 'hu' ? hueRuleSteps(G.match?.game === 'hu' ? G.match : null) : GAMES[key].howTo;
  if (key === 'ww' && G.match?.game === 'ww' && G.match.wwVersion !== 2) steps = WW_V1_STEPS;
  if (key === 'sl' && G.match?.game === 'sl' && G.match.slamVersion !== 2) {
    steps = steps.map((step, i) => i === 0 ? { ...step, d: 'This saved game uses the original rules: RPS winner first, then take turns.' }
      : i === 3 ? { ...step, d: 'Empty your hand first to win. Pass only when blocked. Two consecutive passes end this saved game: fewest cards wins, or a draw with equal hands. Start a new game for free-for-all rules.' } : step);
  }
  return h('ol', { class: 'howto' }, ...steps.map((s, i) => h('li', null,
    h('span', { class: 'n' }, i + 1),
    h('div', null, h('b', null, s.t), h('span', null, s.d)),
    s.art ? h('img', { class: 'wc', src: s.art, alt: '' }) : null)));
}
function showHowTo(key) {
  openSheet({ title: `How to play ${GAMES[key].name}`, body: h('div', { class: 'sheet-body' }, howToList(key)), actions: [{ label: 'Got it', kind: 'ghost' }] });
}
function makeHowTo(box, ctx, game) {
  const skip = h('input', { type: 'checkbox' });
  box.append(h('div', { class: 'howto-wrap' },
    h('div', { class: 'howto-card paper' },
      h('div', { class: 'tape', style: 'top:-12px;left:50%;margin-left:-44px;transform:rotate(-3deg)' }),
      h('span', { class: 'eyebrow' }, 'Before you start'),
      h('div', { class: 'display h2' }, `How to play ${GAMES[game].name}`),
      howToList(game),
      h('label', { class: 'howto-skip' }, skip, 'Don’t show this before every game'),
      h('button', { class: 'btn btn-felt', onclick: () => { if (skip.checked) Pref.set('howto-skip:' + game, '1'); Sound.tap(); ctx.onHowToDone(); } }, 'Got it'),
    )));
  return { update() {} };
}

Screens.shelf = () => {
  let el, note, sheet, names;
  const boxes = {};
  const savedId = (key) => (G.table && G.table.saved && G.table.saved[key]) || null;
  const S = {
    cls: 'shelf-screen',
    mount(e) {
      el = e;
      names = h('span', { class: 'script' });
      // who's at the table and its code on the left, the stats pinned up on the right
      const code = h('span', { class: 'table-code', 'aria-label': 'Table code ' + G.code.split('').join(' ') }, ...G.code.split('').map(codeTile));
      el.append(h('div', { class: 'shelf-head' },
        h('div', { class: 'shelf-title' },
          h('div', { class: 'shelf-names' }, names, code),
          h('h1', { class: 'display h2', style: 'margin:0' }, 'Pick a game')),
        h('button', { class: 'paper stats-btn', onclick: showStats },
          h('span', { class: 'tape' }), svgEl(STATS_ICON), h('span', null, 'All the stats')),
      ));
      const cubby = h('div', { class: 'cubby', role: 'region', 'aria-label': 'Games · scroll to browse', tabindex: '0' });
      for (const key of Object.keys(GAMES)) {
        const g = GAMES[key];
        const box = h('button', { class: `gbox ${g.cls}`, 'aria-label': g.name },
          h('img', { class: 'wc', src: g.art, alt: '' }),
          h('span', { class: 'lbl' }, g.name),
          h('span', { class: 'sticker saved', hidden: true }, 'Saved'));
        box.addEventListener('click', () => pick(key, box));
        boxes[key] = box;
        cubby.append(box);
      }
      sheet = h('div', { class: 'score-grid' });
      const lower = h('div', { class: 'dresser-lower' },
        h('div', { class: 'paper score-sheet' },
          h('div', { class: 'tape', style: 'top:-10px;left:40%;width:70px;transform:rotate(-3deg)' }),
          h('h3', null, 'The score'), sheet),
        h('img', { class: 'wc sprig', src: 'art/sprig-a.png', alt: '' }));
      const dresser = h('div', { class: 'dresser sage-wood' },
        h('div', { class: 'cornice sage-wood' }), cubby, h('div', { class: 'shelf-board sage-wood' }, h('span', { class: 'shelf-browse' }, `${Object.keys(GAMES).length} games · swipe to browse`)), lower);
      note = h('p', { class: 'hand-note shelf-note' });
      el.append(dresser, note,
        h('div', { class: 'shelf-foot' },
          h('button', { class: 'btn btn-ghost foot-btn', onclick: showTableHistory }, h('i', { html: ICON.history }), 'Recent tables'),
          h('button', { class: 'btn btn-ghost foot-btn', onclick: () => { Sound.tap(); showRename(); } }, h('i', { html: ICON.pencil }), 'Change my name'),
          h('button', { class: 'btn btn-ghost foot-btn', onclick: () => openSheet({
            title: 'Get up from the table?',
            body: `You can come back any time with code ${G.code}.`,
            actions: [{ label: 'Leave the table', kind: 'ink', onClick: () => { closeTable(); route(); } }, { label: 'Stay', kind: 'ghost' }],
          }) }, h('i', { html: ICON.leave }), 'Leave the table'),
        ));
    },
    update() { names.textContent = `${myName()} & ${partnerName()}’s`; paintScore(); paintNote(); paintSaved(); },
    onPeers() { paintNote(); },
  };
  function paintScore() {
    const res = (G.table && G.table.results) || {};
    const cells = [h('span'), h('span', { class: 'hd n', title: myName() }, firstName(myName())), h('span', { class: 'hd n', title: partnerName() }, firstName(partnerName()))];
    for (const key of Object.keys(GAMES)) {
      let me = 0, them = 0;
      for (const id in res) { const r = res[id]; if (r.g !== key) continue; if (r.w === G.seat) me++; else if (r.w === other(G.seat)) them++; }
      cells.push(h('span', null, GAMES[key].name), h('span', { class: 'n' }, me), h('span', { class: 'n' }, them));
    }
    sheet.replaceChildren(...cells);
  }
  function paintNote() {
    if (isBotTable()) { note.textContent = `${BOT.name} plays on this phone. Pick a game, then Easy or Hard. Games here never count against your partner.`; return; }
    const p = Live.partner();
    note.textContent = p ? `${partnerName()}’s at the shelf too. Whoever picks a game asks the other to join.` : `${partnerName()} isn’t here right now. Pick a game and they’ll be asked to join when they’re back.`;
  }
  function paintSaved() {
    for (const key in boxes) { const s = boxes[key].querySelector('.sticker.saved'); if (s) s.hidden = !savedId(key); }
  }
  function pick(key, box) {
    const g = GAMES[key];
    Sound.tap(); vibrate(8);
    box.classList.add('pulled');
    const saved = savedId(key);
    const body = h('div', { class: 'sheet-body' },
      saved ? h('p', { style: 'margin:0 0 12px' }, `You have a saved game. Carry on where you left off, or start a new one (the saved game is thrown away).`) : null,
      howToList(key));
    const level = (lv) => ({ label: `Play ${BOT_LEVELS[lv]}`, kind: lv === 'easy' ? 'primary' : 'ink', onClick: () => { Sound.pick(); startMatch(key, lv); } });
    openSheet({
      title: g.name, body,
      actions: isBotTable() ? [level('easy'), level('hard'), { label: 'Put it back', kind: 'ghost' }] : saved
        ? [{ label: 'Carry on the saved game', kind: 'primary', onClick: () => { Sound.pick(); resumeMatch(saved); } },
          { label: 'Start a new game', kind: 'ink', onClick: () => { Sound.pick(); startMatch(key); } },
          { label: 'Put it back', kind: 'ghost' }]
        : [{ label: `Play ${g.name}`, kind: 'primary', onClick: () => { Sound.pick(); startMatch(key); } }, { label: 'Put it back', kind: 'ghost' }],
    });
    setTimeout(() => box.classList.remove('pulled'), 700);
  }
  return S;
};

// ---------------- match shell ----------------
Screens.match = () => {
  let el, phaseEl, phase = null, phaseName = null, introDone = false, howToDone = true;
  const S = {
    cls: 'match',
    mount(e) {
      el = e;
      const m = G.match;
      introDone = Pref.get('intro:' + m.id) === '1';
      // decided once on the way in, so the card doesn't vanish when the partner makes the first pick
      howToDone = Pref.get('howto:' + m.id) === '1' || Pref.get('howto-skip:' + m.game) === '1' || hasProgress(m);
      setBar({ title: GAMES[m.game].name, left: [
        h('button', { class: 'icon-btn', html: ICON.back, 'aria-label': 'Back to the shelf', onclick: confirmLeave }),
        h('button', { class: 'icon-btn', html: ICON.help, 'aria-label': 'How to play', onclick: () => { Sound.tap(); showHowTo(m.game); } }),
      ] });
      phaseEl = h('div', { class: 'phase' });
      el.append(phaseEl);
      Wake.on();
      if (!joinedBy(m, other(G.seat))) G.waitToast = toast(`Waiting for ${partnerName()} to join…`, 3200);
    },
    update() {
      const m = G.match; if (!m) return;
      const st = rpsState(m);
      const want = !howToDone ? 'howto' : (!st.starter || !introDone) && !wwSkipsRPS(m) ? 'rps' : (m.game === 'hu' && m.hueVersion === 2 && !m.hueRules) ? 'hue-rules' : (m.game === 'qf' && !qfSetup(m)) ? 'qf-setup' : (m.game === 'ww' && !wwSetup(m)) ? 'ww-spin' : (m.game === 'sw' && !swSetup(m)) ? 'sw-setup' : m.game;
      if (want !== phaseName) setPhase(want);
      phase && phase.update(m);
    },
    onPeers() { phase && phase.onPeers && phase.onPeers(); },
    // a phase that lays itself out in CSS handles resizes itself (Quickfire: the keyboard coming up must not rebuild it)
    relayout() { if (phase && phase.relayout) { phase.relayout(); return; } if (phaseName) { const n = phaseName; phaseName = null; setPhase(n); phase.update(G.match); } },
    unmount() { phase && phase.destroy && phase.destroy(); G.phase = null; Wake.off(); closeSheet(); },
  };
  function setPhase(name) {
    phase && phase.destroy && phase.destroy();
    phaseEl.replaceChildren();
    phaseName = name; G.phase = name;
    const box = h('div', { class: 'phase-box' });
    phaseEl.append(box);
    const ctx = {
      onIntroDone: () => { introDone = true; Pref.set('intro:' + G.match.id, '1'); S.update(); },
      onHowToDone: () => { howToDone = true; Pref.set('howto:' + G.match.id, '1'); S.update(); },
    };
    if (name === 'howto') phase = makeHowTo(box, ctx, G.match.game);
    else if (name === 'rps') phase = makeRPS(box, ctx);
    else if (name === 'hue-rules') phase = makeHueRules(box);
    else if (name === 'c4') phase = makeC4(box, ctx);
    else if (name === 'hu') phase = makeHU(box, ctx);
    else if (name === 'qf-setup') phase = makeQFSetup(box);
    else if (name === 'qf') phase = makeQF(box, ctx);
    else if (name === 'ww-spin') phase = makeWWSpin(box);
    else if (name === 'ww') phase = makeWW(box, ctx);
    else if (name === 'sl') phase = makeSL(box);
    else if (name === 'sw-setup') phase = makeSWSetup(box);
    else if (name === 'sw') phase = makeSW(box);
    else phase = makeBS(box, ctx);
    setTimeout(() => Bot.poke(), 0); // Otto waits for you to reach the game itself
  }
  function confirmLeave() {
    Sound.tap();
    const m = G.match;
    const over = phase && phase.isOver && phase.isOver();
    if (over || !hasProgress(m)) { backToShelf(); return; } // nothing to save yet
    if (phase && phase.leave && phase.leave()) return; // the game asks in its own words (Word Wheel, once the race is won)
    if (isBotTable()) {
      openSheet({
        title: 'Leave this game?',
        body: `Games against ${BOT.name} aren’t saved, so this one ends here.`,
        actions: [{ label: 'Quit the game', kind: 'ink', onClick: () => quitBotGame(m) }, { label: 'Keep playing', kind: 'ghost' }],
      });
      return;
    }
    openSheet({
      title: 'Leave this game?',
      body: `Save it to finish another time, or quit. Either way it stops for ${partnerName()} too, and they’ll see what you chose.`,
      actions: [
        { label: 'Save and quit', kind: 'primary', onClick: () => saveAndQuit(m) },
        { label: 'Quit without saving', kind: 'ink', onClick: () => quitGame(m) },
        { label: 'Keep playing', kind: 'ghost' },
      ],
    });
  }
  return S;
};

function endSheet(m, { title, sub, body, good, art }) {
  const game = m.game;
  if (good) Sound.win(); else Sound.lose();
  openSheet({
    title, sub, body, art,
    actions: [
      { label: 'Rematch', kind: 'primary', onClick: () => rematch(m.id, game) },
      { label: 'Back to the shelf', kind: 'ghost', onClick: backToShelf },
    ],
  });
}
// the end-of-game card, `ms` after the last move landed, if this game is still on screen
function endSheetSoon(m, isDead, ms, opts) {
  setTimeout(() => { if (!isDead() && G.matchId === m.id) endSheet(m, opts); }, ms);
}
function endBar(m) {
  return h('div', { class: 'btn-row', style: 'width:100%' },
    h('button', { class: 'btn btn-primary', onclick: () => { Sound.pick(); rematch(m.id, m.game); } }, 'Rematch'),
    h('button', { class: 'btn btn-ghost', onclick: () => { Sound.tap(); backToShelf(); } }, 'Shelf'),
  );
}
