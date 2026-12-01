// Rephrase card: three rewrites of the text box's message with Chrome's built-in Gemini Nano (Prompt API).
// Runs in this extension page (shown as an iframe by content.js); text never leaves the computer.
const $ = id => document.getElementById(id);
const post = m => parent.postMessage({ wa: 'rp', ...m }, '*');
const log = t => { $('log').textContent = t; $('log').hidden = !t; };

const LANG = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const SYSTEM = 'You rewrite short business messages (WhatsApp chats and emails) written by a non-native English speaker. ' +
  'Keep the meaning and every fact exactly: names, numbers, prices, dates, places. Fix grammar and spelling. ' +
  'Do not add new information, greetings, sign-offs or placeholders. Reply with JSON only.';
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['polite', 'short', 'polished'],
  properties: { polite: { type: 'string' }, short: { type: 'string' }, polished: { type: 'string' } }
};
const STYLES = [
  ['polite', 'Polite & professional', 'polite and professional, suitable for an email or a formal WhatsApp message'],
  ['short', 'Short & direct', 'short and direct, suitable for a quick chat message'],
  ['polished', 'Polished, same wording', "the writer's own wording, only polished and corrected"]
];

let text = '', base = null, busy = false;
let needsDownload = false; // true only when availability() said the model is not on this computer yet

function show(result) {
  $('opts').replaceChildren(...STYLES.map(([key, title]) => {
    const div = document.createElement('div'); div.className = 'opt';
    const label = document.createElement('label'); label.textContent = title;
    const use = document.createElement('span'); use.textContent = 'Use'; label.append(use);
    const p = document.createElement('p'); p.textContent = result[key];
    div.append(label, p);
    div.addEventListener('click', () => post({ type: 'use', text: result[key] }));
    return div;
  }));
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
  if (!fromClick) log('Starting Gemini Nano…');
  base = await LanguageModel.create(opts);
  if (!$('bar').hidden) { $('bar').hidden = true; log('Gemini Nano is ready.'); }
  return base;
}

async function run(fromClick) {
  if (busy || !text) return;
  busy = true; $('againRow').hidden = true;
  if (!$('dlRow').hidden) { $('dlRow').hidden = true; $('log').focus(); } // the focused button disappears: keep focus in the card
  let s = null;
  try {
    const b = await getSession(fromClick);
    log('Writing 3 versions…');
    s = await b.clone(); // fresh context each time, so "Try again" gives new wording
    const ask = 'Rewrite this message in three ways:\n' +
      STYLES.map(([key, , how]) => `- ${key}: ${how}`).join('\n') + '\n\nMessage:\n"""\n' + text + '\n"""';
    const raw = await s.prompt(ask, { responseConstraint: SCHEMA });
    const result = JSON.parse(raw);
    for (const [key] of STYLES) result[key] = String(result[key] || '').trim().replace(/^"(.*)"$/s, '$1');
    show(result);
    log('Click a version to use it. ⌘Z in the text box undoes it.');
  } catch (e) {
    log(e && e.name === 'NotAllowedError' ? 'Chrome needs a click to start Gemini Nano. Press the button below.'
      : e && e.name === 'QuotaExceededError' ? 'The message is too long to rephrase. Try a shorter part.'
      : 'Could not rephrase: ' + ((e && e.message) || e));
    if (e && e.name === 'NotAllowedError') $('dlRow').hidden = false;
  } finally {
    try { s && s.destroy(); } catch (_) {}
    busy = false; $('againRow').hidden = !$('opts').children.length;
  }
}

async function start() {
  if (!('LanguageModel' in self)) {
    return log("This Chrome has no built-in AI (Gemini Nano). Update to Chrome 148 or newer; " +
      'if it is still missing, check chrome://on-device-internals.');
  }
  let a;
  try { a = await LanguageModel.availability(LANG); } catch (_) { a = 'unavailable'; }
  if (a === 'unavailable') return log("Gemini Nano can't run on this device (it needs about 22 GB free disk space and 16 GB memory).");
  if (a === 'available') return run(false);
  needsDownload = true;
  // downloadable / downloading: Chrome only starts the download from a click inside this card
  $('dlRow').hidden = false;
  log(a === 'downloading' ? 'Gemini Nano is still downloading. Press the button to continue.'
    : 'Gemini Nano needs a one-time download (a few GB). Press the button to start.');
}

$('dl').addEventListener('click', () => run(true));
$('again').addEventListener('click', () => run(false));
$('close').addEventListener('click', () => post({ type: 'close' }));
addEventListener('keydown', e => { if (e.key === 'Escape') post({ type: 'close' }); });
addEventListener('message', e => {
  if (e.source !== parent || !e.data || e.data.wa !== 'rp-text') return;
  text = String(e.data.text || '').trim().slice(0, 4000);
  start();
});
addEventListener('pagehide', () => { try { base && base.destroy(); } catch (_) {} }); // free memory when the card closes
new ResizeObserver(() => post({ type: 'size', h: Math.ceil(document.body.getBoundingClientRect().height) })).observe(document.body);
post({ type: 'ready' });
