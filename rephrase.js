// Rephrase card: rewrites of the text box's message with Chrome's built-in Gemini Nano (Prompt API).
// Runs in this extension page (shown as an iframe by content.js); text never leaves the computer.
// Speed: content.js loads this page (and the model) when the mouse reaches ✨ and keeps it for 2 minutes
// after the card closes; each version streams in as it is written, one after another.
const $ = id => document.getElementById(id);
const post = m => parent.postMessage({ wa: 'rp', ...m }, '*');
const log = t => { $('log').textContent = t; $('log').hidden = !t; };

const LANG = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const SYSTEM = 'You rewrite short business messages (WhatsApp chats and emails) written by a non-native English speaker. ' +
  'Keep the meaning and every fact exactly: names, numbers, prices, dates, places. Fix grammar and spelling. ' +
  'Do not add new information, greetings, sign-offs or placeholders. Reply with the rewritten message only, ' +
  'without quotes, labels or explanations.';
const STYLES = [
  ['polite', 'Polite & professional', 'polite and professional, suitable for an email or a formal WhatsApp message'],
  ['short', 'Short & direct', 'short and direct, suitable for a quick chat message'],
  ['polished', 'Polished, same wording', "in the writer's own wording, only polished and corrected"]
];

let text = '', base = null, busy = false, stopper = null, first = 'polite', rows = [], queue = Promise.resolve();
let needsDownload = false; // true only when availability() said the model is not on this computer yet

// setting "Rephrase writes first" in the panel: the favourite is written first, then the others follow automatically
function loadFirst() {
  return new Promise(res => {
    try { chrome.storage.sync.get({ rpStyle: 'polite' }, s => { first = s.rpStyle || 'polite'; res(); }); } catch (_) { res(); }
  });
}

const clean = t => t.trim().replace(/^(here('| i)s|sure)[^:\n]*:\s*/i, '').replace(/^["“](.*)["”]$/s, '$1').trim();

// one row per style; state: idle (click to write) → writing → done (click to use) / failed (click to retry)
function makeRow([key, title, how]) {
  const div = document.createElement('div'); div.className = 'opt';
  const label = document.createElement('label'); label.textContent = title;
  const act = document.createElement('span'); label.append(act);
  const p = document.createElement('p');
  div.append(label, p);
  const row = { key, title, how, state: 'idle', result: '', gen: 0 };
  row.set = (state, t) => {
    row.state = state;
    div.classList.toggle('idle', state === 'idle' || state === 'failed' || state === 'queued');
    act.textContent = { idle: 'Write', queued: '…', writing: '…', done: 'Use', failed: 'Retry' }[state];
    p.textContent = state === 'idle' ? 'Click to write this version' : state === 'queued' ? 'Waiting…'
      : state === 'failed' ? 'Could not write this version' : t;
  };
  div.addEventListener('click', () => {
    if (row.state === 'done') post({ type: 'use', text: row.result });
    else if (row.state === 'idle' || row.state === 'failed') write(row);
  });
  row.set('idle');
  $('opts').append(div);
  return row;
}

// writes run one at a time (the model handles one prompt at a time anyway), streaming into the row
function write(row) {
  if (row.state === 'writing' || row.state === 'queued') return queue;
  row.set('queued');
  const signal = stopper.signal, gen = ++row.gen;
  const mine = () => row.gen === gen; // a newer write of this row (Try again) wins
  queue = queue.then(async () => {
    if (signal.aborted || !mine()) { if (mine()) row.set('idle'); return; }
    row.set('writing', '');
    busy = true; $('opts').setAttribute('aria-busy', 'true'); $('againRow').hidden = true;
    let s = null;
    try {
      const b = await getSession(false);
      log('Writing "' + row.title + '"…');
      s = await b.clone(); // fresh context per version: no leftovers from other versions or earlier tries
      let out = '';
      const ask = 'Rewrite this message so it is ' + row.how + '.\n\nMessage:\n"""\n' + text + '\n"""';
      for await (const chunk of s.promptStreaming(ask, { signal })) {
        out += chunk; if (mine()) row.set('writing', out);
      }
      if (!mine()) return;
      row.result = clean(out);
      row.result ? row.set('done', row.result) : row.set('failed');
      log(rows.some(r => r.state === 'queued') ? 'Click a version to use it while the others are written.' : 'Click a version to use it. ⌘Z in the text box undoes it.');
    } catch (e) {
      if (!mine()) { /* replaced by a newer write */ }
      else if (e && e.name === 'AbortError') row.set('idle');
      else {
        row.set('failed');
        log(e && e.name === 'QuotaExceededError' ? 'The message is too long to rephrase. Try a shorter part.'
          : 'Could not rephrase: ' + ((e && e.message) || e));
      }
    } finally {
      try { s && s.destroy(); } catch (_) {}
      $('opts').setAttribute('aria-busy', 'false');
      busy = false; $('againRow').hidden = !rows.some(r => r.state === 'done');
    }
  });
  return queue;
}

async function run(fromClick) {
  if (!text) return;
  if (!$('dlRow').hidden) { $('dlRow').hidden = true; $('log').focus(); } // the focused button disappears: keep focus in the card
  if (stopper) stopper.abort();
  stopper = new AbortController();
  try {
    await getSession(fromClick); // loads (or downloads, after the button click) before rows appear
  } catch (e) {
    log(e && e.name === 'NotAllowedError' ? 'Chrome needs a click to start Gemini Nano. Press the button below.'
      : 'Could not start Gemini Nano: ' + ((e && e.message) || e));
    if (e && e.name === 'NotAllowedError') $('dlRow').hidden = false;
    return;
  }
  await loadFirst();
  $('opts').replaceChildren(); $('againRow').hidden = true;
  rows = STYLES.map(makeRow);
  // favourite first, then the others one after another, no click needed
  const fav = rows.find(r => r.key === first) || rows[0];
  for (const r of [fav, ...rows.filter(r => r !== fav)]) write(r);
}

// "Try again": new wording for every version already written (the others stay "Write")
function again() {
  if (stopper) stopper.abort();
  stopper = new AbortController();
  for (const r of rows) if (r.state === 'done' || r.state === 'failed') { r.set('idle'); write(r); }
}

async function getSession(fromClick) {
  if (base) return base;
  const opts = {
    ...LANG,
    initialPrompts: [{ role: 'system', content: SYSTEM }],
    monitor(m) {
      m.addEventListener('downloadprogress', e => {
        // Chrome always reports 0%…100% while it loads the model, even when it is already downloaded;
        // only show it as a download when the model really is missing
        if (!needsDownload) return;
        $('bar').hidden = false; $('bar').value = e.loaded;
        log('Downloading Gemini Nano… ' + Math.round(e.loaded * 100) + '% (only the first time)');
      });
    }
  };
  if (!fromClick && text) log('Starting Gemini Nano…');
  base = await LanguageModel.create(opts);
  if (!$('bar').hidden) { $('bar').hidden = true; log('Gemini Nano is ready.'); }
  return base;
}

async function availability() {
  if (!('LanguageModel' in self)) return 'missing';
  try { return await LanguageModel.availability(LANG); } catch (_) { return 'unavailable'; }
}

async function start() {
  const a = await availability();
  if (a === 'missing') {
    return log("This Chrome has no built-in AI (Gemini Nano). Update to Chrome 148 or newer; " +
      'if it is still missing, check chrome://on-device-internals.');
  }
  if (a === 'unavailable') return log("Gemini Nano can't run on this device (it needs about 22 GB free disk space and 16 GB memory).");
  if (a === 'available') return run(false);
  needsDownload = true;
  // downloadable / downloading: Chrome only starts the download from a click inside this card
  $('dlRow').hidden = false;
  log(a === 'downloading' ? 'Gemini Nano is still downloading. Press the button to continue.'
    : 'Gemini Nano needs a one-time download (a few GB). Press the button to start.');
}

// warm-up while the mouse is on ✨: load the model in the background, never start a download
async function warm() {
  if (base || (await availability()) !== 'available') return;
  try { await getSession(false); } catch (_) {}
}

$('dl').addEventListener('click', () => run(true));
$('again').addEventListener('click', again);
$('close').addEventListener('click', () => post({ type: 'close' }));
addEventListener('keydown', e => { if (e.key === 'Escape') post({ type: 'close' }); });
addEventListener('message', e => {
  if (e.source !== parent || !e.data) return;
  if (e.data.wa === 'rp-warm') warm();
  else if (e.data.wa === 'rp-hide') { if (stopper) stopper.abort(); } // card closed: stop writing
  else if (e.data.wa === 'rp-text') {
    if (stopper) stopper.abort();
    text = String(e.data.text || '').trim().slice(0, 4000);
    $('opts').replaceChildren(); $('againRow').hidden = true; log('');
    rows = [];
    queue.then(start); // let a stopped write finish first
  }
});
addEventListener('pagehide', () => { try { base && base.destroy(); } catch (_) {} }); // free memory when the card is removed
new ResizeObserver(() => post({ type: 'size', h: Math.ceil(document.body.getBoundingClientRect().height) })).observe(document.body);
post({ type: 'ready' });
