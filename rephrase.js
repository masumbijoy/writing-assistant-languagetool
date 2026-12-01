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

let text = '', base = null, busy = false, stopper = null, styles = STYLES;
let needsDownload = false; // true only when availability() said the model is not on this computer yet

// which versions to write (setting "Rephrase gives" in the panel): all 3, or one style for speed
function loadStyles() {
  return new Promise(res => {
    try {
      chrome.storage.sync.get({ rpStyle: 'all' }, s => {
        styles = s.rpStyle === 'all' ? STYLES : STYLES.filter(([k]) => k === s.rpStyle);
        if (!styles.length) styles = STYLES;
        res();
      });
    } catch (_) { res(); }
  });
}

const clean = t => t.trim().replace(/^(here('| i)s|sure)[^:\n]*:\s*/i, '').replace(/^["“](.*)["”]$/s, '$1').trim();

function makeOption(title) {
  const div = document.createElement('div'); div.className = 'opt';
  const label = document.createElement('label'); label.textContent = title;
  const use = document.createElement('span'); use.textContent = '…'; label.append(use);
  const p = document.createElement('p'); p.textContent = '';
  div.append(label, p);
  $('opts').append(div);
  return {
    write: t => { p.textContent = t; },
    done: t => {
      p.textContent = t; use.textContent = 'Use';
      div.addEventListener('click', () => post({ type: 'use', text: t }));
    },
    fail: () => { use.textContent = ''; p.textContent = '(could not write this version)'; }
  };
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

async function run(fromClick) {
  if (busy || !text) return;
  busy = true; $('againRow').hidden = true;
  if (!$('dlRow').hidden) { $('dlRow').hidden = true; $('log').focus(); } // the focused button disappears: keep focus in the card
  $('opts').replaceChildren(); $('opts').setAttribute('aria-busy', 'true');
  stopper = new AbortController();
  const signal = stopper.signal;
  try {
    const b = await getSession(fromClick);
    await loadStyles();
    log(styles.length > 1 ? 'Writing ' + styles.length + ' versions…' : 'Writing…');
    for (const [, title, how] of styles) {
      if (signal.aborted) break;
      const opt = makeOption(title);
      let s = null;
      try {
        s = await b.clone(); // fresh context per version: no leftovers from other versions or earlier tries
        let out = '';
        for await (const chunk of s.promptStreaming(`Rewrite this message so it is ${how}.\n\nMessage:\n"""\n${text}\n"""`, { signal })) {
          out += chunk; opt.write(out);
        }
        const final = clean(out);
        final ? opt.done(final) : opt.fail();
      } catch (e) {
        if (e && e.name === 'AbortError') break;
        if (e && (e.name === 'NotAllowedError' || e.name === 'QuotaExceededError')) throw e;
        opt.fail();
      } finally {
        try { s && s.destroy(); } catch (_) {}
      }
    }
    if (!signal.aborted) log('Click a version to use it. ⌘Z in the text box undoes it.');
  } catch (e) {
    log(e && e.name === 'NotAllowedError' ? 'Chrome needs a click to start Gemini Nano. Press the button below.'
      : e && e.name === 'QuotaExceededError' ? 'The message is too long to rephrase. Try a shorter part.'
      : 'Could not rephrase: ' + ((e && e.message) || e));
    if (e && e.name === 'NotAllowedError') $('dlRow').hidden = false;
  } finally {
    $('opts').setAttribute('aria-busy', 'false');
    busy = false; $('againRow').hidden = !$('opts').children.length || signal.aborted;
  }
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
$('again').addEventListener('click', () => run(false));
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
    const go = () => (busy ? setTimeout(go, 50) : start()); // let a stopped run finish first
    go();
  }
});
addEventListener('pagehide', () => { try { base && base.destroy(); } catch (_) {} }); // free memory when the card is removed
new ResizeObserver(() => post({ type: 'size', h: Math.ceil(document.body.getBoundingClientRect().height) })).observe(document.body);
post({ type: 'ready' });
