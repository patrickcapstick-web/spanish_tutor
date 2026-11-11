'use strict';
/* Autopilot: FSI-style drills in any language, with spaced review, recorded audio and speech checking. */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.8-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8z"/></svg>';
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 1 0-7 0v5A3.5 3.5 0 0 0 12 14zm6-3.6a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.9V19H8.5a1 1 0 1 0 0 2h7a1 1 0 1 0 0-2H13v-2.7a6 6 0 0 0 5-5.9z"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
const SPIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 1 1 0 1 0-2 0 7 7 0 1 1-7-7 1 1 0 1 0 0-2z"/></svg>';
const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.4 9.4a1 1 0 0 1 1.4 0L12 12.6l3.2-3.2a1 1 0 1 1 1.4 1.4l-3.9 3.9a1 1 0 0 1-1.4 0L7.4 10.8a1 1 0 0 1 0-1.4z"/></svg>';
const INT = [0, 1, 3, 7, 14, 30, 60];
const REVIEW_CAP = 25;
// Speed grading: a correct spoken answer counts as automatic only if you start talking within this time.
const FAST_AUDIO = 2500;    // ms after a spoken prompt (substitution and transformation drills) finishes
const FAST_READ = 3500;     // ms after an English prompt appears, which you have to read first
const TAP_ALLOWANCE = 1000; // extra ms when you tap the mic yourself instead of using hands-free
// Hands-free counts down 3, 2, 1 before you speak. Speed is then timed from the end of the countdown,
// since the countdown itself gives thinking time. Starting to talk during the countdown counts as instant.
const COUNTDOWN = 3;        // seconds
const FAST_AFTER_GO = 1500; // ms after the countdown ends
const REPO = 'https://github.com/patrickcapstick-web/spanish_tutor';

/* ---------- storage ---------- */
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} },
};
const PASS_KEY = 'sinpensar.passcode';
const COURSE_KEY = 'sinpensar.course';
const stateKey = (id) => (id === 'es' ? 'sinpensar.v1' : `sinpensar.${id}.v1`); // Spanish keeps its original key

/* ---------- course ---------- */
let INDEX = [];
let C = null;            // the course being studied
let U = [];
let CARDS = [];
let BY = {};
let AUDIO = { files: {} };

function buildCards(course) {
  C = course;
  U = course.units;
  CARDS = [];
  BY = {};
  U.forEach((u, ui) => {
    const add = (c) => { c.u = ui; CARDS.push(c); BY[c.id] = c; };
    u.dialogue.forEach((l, i) => add({
      id: `${u.id}.d${i}`, kind: 'line', who: l.speaker, target: l.target, rom: l.rom || '', en: l.en, alts: [l.target], kana: l.kana || null,
      base: '', cue: '', how: C.sayIt, label: `Dialogue ${ui + 1}.${i + 1}`,
    }));
    u.drills.forEach((g, gi) => g.items.forEach((it, i) => add({
      id: `${u.id}.g${gi}.${i}`, kind: g.kind, how: g.instruction,
      base: g.kind === 'tr' ? '' : it.base, baseRom: it.baseRom || '', baseEn: it.baseEn || '',
      en: g.kind === 'tr' ? it.en : '', cue: it.cue || '', cueRom: it.cueRom || '', cueEn: it.cueEn || '',
      target: it.answers[0], rom: it.answerRom || '', alts: it.answers, kana: it.kana || null, label: `${g.type} ${ui + 1}.${gi + 1}.${i + 1}`,
    })));
  });
}
const newLeft = () => CARDS.filter((c) => !S.cards[c.id]).length;

/* Variant tokens such as {p} are filled in from the learner's chosen option. */
function variant() {
  const opts = C && C.variants && C.variants.options;
  if (!opts) return null;
  return opts.find((o) => o.id === S.variant) || opts[0];
}
const fill = (text, map) => (map && text ? String(text).replace(/\{[^}]+\}/g, (t) => (t in map ? map[t] : t)) : text || '');
const R = (text) => fill(text, variant() && variant().replace);
const RR = (rom) => fill(rom, variant() && variant().romReplace);
const showRom = () => S.showRom !== false;
const romLine = (rom, cls = 'rom') => (rom && showRom() ? `<p class="${cls}">${esc(RR(rom))}</p>` : '');
const noteHtml = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

/* ---------- answer checking ---------- */
function today() { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); }
function norm(s) {
  let n = String(s).toLowerCase().normalize('NFC').replace(/[¿?¡!.,;:"'’‘()«»“”„…。、！？]/g, ' ');
  for (const w of (C.optionalWords || [])) {
    const wn = w.toLowerCase().normalize('NFC');
    n = C.noSpaces ? n.split(wn).join(' ') : n.replace(new RegExp(`(^|\\s)${wn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'g'), ' ');
  }
  n = n.replace(/\s+/g, ' ').trim();
  return C.noSpaces ? n.replace(/\s/g, '') : n;
}
function bare(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function check(card, input, reading) {
  const n = norm(input);
  if (!n) return 'no';
  if (card.kana) {
    // Japanese: also accept an answer whose pronunciation matches, typed in kana or heard in speech.
    const k = card.kana.map((x) => phon(norm(x)));
    if (/^[\u3041-\u30ffー]+$/.test(n) && k.includes(phon(n))) return 'ok';
    if (reading && k.includes(phon(norm(reading)))) return 'ok';
  }
  const alts = card.alts.map(R);
  const c = alts.map(norm);
  const pron = C.pronouns || [];
  if (card.cue && pron.includes(card.cue)) alts.forEach((a) => c.push(norm(`${card.cue} ${a}`)));
  if (c.includes(n)) return 'ok';
  if (c.map(bare).includes(bare(n))) return 'accent';
  return 'no';
}
// Speech recognition writes numbers as digits; turn them back into words before comparing.
const ES_NUM = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve', 'treinta'];
const esNum = (n) => { n = +n; return n <= 30 ? ES_NUM[n] : ({ 40: 'cuarenta', 50: 'cincuenta', 60: 'sesenta' })[n] || String(n); };
const TH_DIG = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
function thNum(n) {
  n = +n;
  if (!Number.isFinite(n) || n > 99999) return String(n);
  if (n === 0) return TH_DIG[0];
  const units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น'];
  const ds = String(n).split('').reverse();
  let out = '';
  for (let i = ds.length - 1; i >= 0; i--) {
    const d = +ds[i];
    if (!d) continue;
    if (i === 1) out += (d === 1 ? '' : d === 2 ? 'ยี่' : TH_DIG[d]) + 'สิบ';
    else if (i === 0) out += d === 1 && n > 10 ? 'เอ็ด' : TH_DIG[d];
    else out += (d === 1 && i === ds.length - 1 ? '' : TH_DIG[d]) + units[i]; // "ร้อย" for 100, as people say it
  }
  return out;
}
const IT_NUM = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
const IT_TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
function itNum(n) {
  n = +n;
  if (n < 20) return IT_NUM[n];
  if (n < 100) { const t = IT_TENS[Math.floor(n / 10)]; const u = n % 10; if (!u) return t; return (u === 1 || u === 8 ? t.slice(0, -1) : t) + (u === 3 ? 'tré' : IT_NUM[u]); }
  return String(n);
}
const FR_NUM = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const FR_TENS = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
function frNum(n) {
  n = +n;
  if (n <= 16) return FR_NUM[n];
  if (n < 20) return `dix-${FR_NUM[n - 10]}`;
  if (n < 70) { const t = FR_TENS[Math.floor(n / 10)]; const u = n % 10; return !u ? t : u === 1 ? `${t} et un` : `${t}-${FR_NUM[u]}`; }
  if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${frNum(n - 60)}`;
  if (n === 80) return 'quatre-vingts';
  if (n < 100) return `quatre-vingt-${frNum(n - 80)}`;
  return String(n);
}
const JA_D = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function jaNum(n) {
  n = +n;
  if (!Number.isInteger(n) || n > 99999) return String(n);
  if (!n) return '零';
  let out = '';
  if (n >= 10000) { out += JA_D[Math.floor(n / 10000)] + '万'; n %= 10000; }
  [[1000, '千'], [100, '百'], [10, '十']].forEach(([v, u]) => { const d = Math.floor(n / v); if (d) out += (d === 1 ? '' : JA_D[d]) + u; n %= v; });
  return out + JA_D[n];
}
function frHour(h) { h = +h; return h === 1 ? 'une heure' : `${frNum(h)} heures`; }
function spokenToText(s) {
  s = String(s).replace(/(\d),(\d{3})/g, '$1$2');
  if (C.numbers === 'es') {
    return s.replace(/(\d{1,2})[:.](\d{2})/g, (m, h, mm) => { mm = +mm; return esNum(h) + (mm === 30 ? ' y media' : mm === 15 ? ' y cuarto' : mm === 0 ? '' : ` y ${esNum(mm)}`); })
      .replace(/€/g, ' euros ').replace(/\d+/g, (d) => esNum(d)).replace(/\b(la) uno\b/gi, '$1 una');
  }
  if (C.numbers === 'th') return s.replace(/\d+/g, (d) => thNum(d));
  if (C.numbers === 'ja') return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\d+/g, (d) => jaNum(d));
  if (C.numbers === 'fr') {
    return s.replace(/(\d{1,2})\s?[h:]\s?(\d{2})?\b/gi, (m, h, mm) => { mm = +(mm || 0); return frHour(h) + (mm === 30 ? ' et demie' : mm === 15 ? ' et quart' : mm === 0 ? '' : ` ${frNum(mm)}`); })
      .replace(/(\d+),(\d{2})\s?€/g, (m, e, c) => `${frNum(e)} euros ${frNum(c)}`).replace(/€/g, ' euros ').replace(/\d+/g, (d) => frNum(d)).replace(/\bun heure/g, 'une heure');
  }
  if (C.numbers === 'it') {
    return s.replace(/(\d{1,2})[:.](\d{2})/g, (m, h, mm) => { mm = +mm; const hw = +h === 1 ? "l'una" : `le ${itNum(h)}`; return hw + (mm === 30 ? ' e mezza' : mm === 15 ? ' e un quarto' : mm === 0 ? '' : ` e ${itNum(mm)}`); })
      .replace(/\balle le /g, 'alle ').replace(/\balle l'una/g, "all'una").replace(/\ba l'una/g, "all'una").replace(/€/g, ' euro ').replace(/\d+/g, (d) => itNum(d)).replace(/\balle uno\b/g, "all'una");
  }
  return s;
}
// Japanese readings: katakana with long vowels collapsed and particle spellings merged (は/わ, を/お, へ/え),
// so とおい, トーイ and 遠い (read トオイ) all compare equal.
const ROWS = { a: 'アカサタナハマヤラワガザダバパャァ', i: 'イキシチニヒミリギジヂビピィ', u: 'ウクスツヌフムユルグズヅブプュゥ', e: 'エケセテネヘメレゲゼデベペェ', o: 'オコソトノホモヨロヲゴゾドボポョォ' };
const vowelOf = (ch) => Object.keys(ROWS).find((v) => ROWS[v].includes(ch));
const LONG = { a: 'ア', i: 'イ', u: 'ウ', e: 'エイ', o: 'オウ' };
function phon(s) {
  const k = String(s).replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/[ー\s・]/g, '');
  let out = '';
  for (const ch of k) {
    const v = vowelOf(out.slice(-1));
    if (v && LONG[v].includes(ch)) continue;
    out += ch;
  }
  return out.replace(/ハ/g, 'ワ').replace(/ヲ/g, 'オ').replace(/ヘ/g, 'エ').replace(/ヂ/g, 'ジ').replace(/ヅ/g, 'ズ');
}
function checkSpoken(card, text, reading) { return check(card, spokenToText(text), reading) === 'no' ? 'no' : 'ok'; }

/* ---------- state (per language, this device) ---------- */
function clean(r) {
  const s = { cards: {}, streak: 0, last: 0, mode: 'speak', slow: false, hands: true, hv: 2, perDay: 10, showRom: true, variant: '', newDay: 0, newCount: 0, t: 0 };
  if (!r || typeof r !== 'object') return s;
  if (r.cards && typeof r.cards === 'object') {
    for (const k in r.cards) {
      const c = r.cards[k];
      if (/\.l$/.test(k)) continue; // listening cards were removed; drop their saved progress
      if (c && typeof c.b === 'number' && typeof c.d === 'number') {
        s.cards[k] = { b: c.b, d: c.d, n: c.n || 0 };
        const f = c.f;
        if (f && typeof f.s === 'number' && typeof f.k === 'number' && typeof f.lr === 'number') {
          s.cards[k].f = { s: f.s, k: f.k, st: f.st || 2, rp: f.rp || 0, ls: f.ls || 0, lr: f.lr };
        }
      }
    }
  }
  ['streak', 'last', 'newDay', 'newCount', 't'].forEach((k) => { if (typeof r[k] === 'number') s[k] = r[k]; });
  if (r.snd && typeof r.snd === 'object') {
    s.snd = {};
    for (const k in r.snd) if (typeof r.snd[k] === 'string' && /^[01]*$/.test(r.snd[k])) s.snd[k] = r.snd[k].slice(-20);
  }
  if (r.mode === 'type') s.mode = 'type';
  s.slow = !!r.slow;
  // Hands-free became the default in October 2026; hv marks state saved after that, so earlier
  // "off" values (the old default) switch to on once, and later choices are kept.
  s.hands = r.hv === 2 ? r.hands !== false : true;
  if ([5, 10, 15, 20].includes(r.perDay)) s.perDay = r.perDay;
  if (r.showRom === false) s.showRom = false;
  if (typeof r.variant === 'string') s.variant = r.variant;
  return s;
}
let S = clean(null);
let PASS = store.get(PASS_KEY) || '';
let needPass = false; // set when the server says a passcode is required
function save() { if (!C) return; S.t = Date.now(); store.set(stateKey(C.id), JSON.stringify(S)); }
function loadState(id) { try { return clean(JSON.parse(store.get(stateKey(id)))); } catch { return clean(null); } }

/* ---------- audio ---------- */
const player = new Audio();
player.preload = 'auto';
let queue = [];
let audioDone = null; // runs once when the current playback (and its queue) finishes
let playGen = 0;      // bumps on every stop, so events from interrupted audio are ignored
const warmed = new Set();
let ttsVoice = null;
const audioFile = (t) => (t && AUDIO.files && AUDIO.files[t]) || null;

function pickVoice() {
  if (!('speechSynthesis' in window) || !C) return;
  const vs = speechSynthesis.getVoices();
  const lang = (C.lang || C.speechLanguage || '').toLowerCase();
  const base = lang.split('-')[0];
  ttsVoice = vs.find((v) => v.lang.toLowerCase().replace('_', '-') === lang) || vs.find((v) => v.lang.toLowerCase().startsWith(base)) || null;
}
function stopAll() {
  playGen++;
  audioDone = null;
  try { player.pause(); } catch {}
  try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch {}
}
function finishAudio() { const f = audioDone; audioDone = null; if (f) f(); }
function playNext() { if (queue.length) setTimeout(() => playNow(queue.shift()), 350); else finishAudio(); }
function playNow(t) {
  const g = playGen;
  let fired = false;
  const done = () => { if (fired || g !== playGen) return; fired = true; playNext(); };
  const f = audioFile(t);
  const src = talkAudio.get(t) || (f && `/audio/${C.id}/${f}`);
  const rate = S.slow ? 0.75 : 1;
  if (src) {
    player.onended = done;
    player.onerror = done;
    player.src = src;
    player.defaultPlaybackRate = rate;
    player.playbackRate = rate;
    const p = player.play();
    if (p) p.catch((e) => { if (e && e.name === 'NotAllowedError') done(); });
    return;
  }
  if (!('speechSynthesis' in window)) { setTimeout(done, 0); return; }
  try {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = C.lang || C.speechLanguage;
    if (ttsVoice) u.voice = ttsVoice;
    u.rate = S.slow ? 0.7 : 0.95;
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
    setTimeout(done, 2000 + String(t).length * 120); // some browsers never fire onend
  } catch { setTimeout(done, 0); }
}
// Plays one sentence. cb runs when it has finished playing (used to start listening after a prompt).
function say(t, cb) { queue = []; stopAll(); audioDone = cb || null; if (!t) { finishAudio(); return; } playNow(R(t)); }
function sayAll(list) { if (!list.length) return; const l = list.map(R); queue = l.slice(1); stopAll(); playNow(l[0]); }
function warm(c) {
  if (!c) return;
  [c.base, c.target].forEach((t) => {
    const f = audioFile(R(t));
    if (f && !warmed.has(f)) { warmed.add(f); fetch(`/audio/${C.id}/${f}`).catch(() => {}); }
  });
}

/* ---------- recording and speech checking ---------- */
let rec = null;
let recTimer = 0;
let micBlocked = false;
let passErr = '';
const micSupported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const speechOn = () => S.mode === 'speak' && (!needPass || !!PASS) && micSupported() && !micBlocked;
function speechWhy() {
  if (S.mode !== 'speak') return '';
  if (!micSupported()) return 'This browser can’t record audio, so grade yourself.';
  if (micBlocked) return 'Microphone access is blocked, so grade yourself. Allow the microphone for this site in your browser settings to turn checking back on.';
  if (needPass && !PASS) return 'This app needs a passcode for speech checking. Enter it on the Today screen under Settings.';
  return '';
}
/* Hands-free: after a prompt plays, listening starts on its own, stops when you go quiet,
   and a correct answer moves to the next card by itself. */
const handsOn = () => !!(S.hands && sess && !sess.end && !sess.paused && tab === 'today' && speechOn() && document.visibilityState !== 'hidden');
const limitFor = (card, hands) => (hands ? FAST_AFTER_GO : (card.base ? FAST_AUDIO : FAST_READ) + TAP_ALLOWANCE);
const live = (tok) => !!(sess && !sess.end && sess.tok === tok);

// One AudioContext, created on a tap so phone browsers let it run. It measures how loud the mic is,
// to tell when you start talking (your speed) and when you stop (so recording ends by itself).
let actx = null;
function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!actx) actx = new AC();
    if (actx.state === 'suspended') actx.resume().catch(() => {});
  } catch {}
}
// wait: give up if nothing is said by then. pauseMs: how long a silence ends the answer.
// alive(): false once the recording is no longer wanted. onOnset(t): called when speech starts.
// Real rooms are never silent, so this is deliberately hard to fool: it spends the first moment learning
// the background noise (and ignoring the pop a phone mic makes when it opens), only counts sound that
// lasts as speech, and treats a short blip followed by quiet (a cough, a breath, a bump) as not an answer.
const SETTLE_MS = 450;  // learn the room, ignore the mic-open pop
const ONSET_MS = 200;   // sound must last this long to count as the start of speech
const MIN_VOICE = 450;  // speech shorter than this, then quiet, is treated as a blip
function listen(stream, { wait, pauseMs = 900, alive, onOnset, stopFn }) {
  if (!actx) return null;
  let src;
  let an;
  try { src = actx.createMediaStreamSource(stream); an = actx.createAnalyser(); an.fftSize = 1024; src.connect(an); } catch { return null; }
  const buf = new Float32Array(an.fftSize);
  const t1 = performance.now();
  const v = { ok: true, heard: false, stop };
  let noise = 0;  // running estimate of background noise
  let cal = [];   // levels heard while settling
  let loud = 0;   // ms of continuous sound
  let first = 0;
  let quiet = 0;
  let voiced = 0; // ms of sound since speech started
  const iv = setInterval(() => {
    if (!alive()) { stop(); return; }
    if (actx.state !== 'running') { if (performance.now() - t1 > 400) { v.ok = false; stop(); } return; }
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    const now = performance.now();
    if (now - t1 < SETTLE_MS) { cal.push(rms); return; }
    if (cal) {
      // Median of the settling window: a pop or click doesn't skew it.
      cal.sort((a, b) => a - b);
      noise = Math.max(0.003, cal.length ? cal[Math.floor(cal.length / 2)] : 0.004);
      cal = null;
    }
    const speechLvl = Math.max(0.02, noise * 3.5);
    const quietLvl = Math.max(0.012, noise * 2);
    if (!v.heard) {
      if (rms > speechLvl) {
        if (!loud) first = now;
        loud += 50;
        if (loud >= ONSET_MS) { v.heard = true; voiced = loud; quiet = 0; if (onOnset) onOnset(first); }
      } else { loud = 0; noise = noise * 0.95 + rms * 0.05; }
      if (!v.heard && now - t1 > wait) { stop(); stopFn(); }
    } else if (rms < quietLvl) {
      if (!quiet) quiet = now;
      else if (now - quiet > pauseMs) {
        if (voiced < MIN_VOICE) { v.heard = false; loud = 0; quiet = 0; voiced = 0; if (onOnset) onOnset(0); } // a blip: keep waiting
        else { stop(); stopFn(); }
      }
    } else { quiet = 0; voiced += 50; }
  }, 50);
  function stop() { clearInterval(iv); try { src.disconnect(); } catch {} }
  return v;
}
function afterPrompt(tok) {
  return () => {
    if (!live(tok) || sess.shown || sess.phase || (cur().phase === 'learn' && sess.res === 'ok')) return;
    sess.t0 = performance.now(); // speed is measured from here
    if (handsOn()) setTimeout(() => { if (live(tok) && !sess.shown && !sess.phase && handsOn()) startRec(true); }, 150);
  };
}
let starting = false;
let cdTimer = 0;
// cnt: countdown seconds before "Speak now" (hands-free only; 0 for a quick retry).
async function startRec(auto = false, cnt = COUNTDOWN) {
  if (!sess || sess.end || sess.phase || starting) return;
  const tok = sess.tok;
  const card = BY[cur().id];
  if (!sess.t0) sess.t0 = performance.now();
  starting = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
    starting = false;
    // A browser that refuses to open the mic without a tap: pause hands-free rather than give up on checking.
    if (auto && live(tok)) { sess.paused = true; sess.micErr = 'Tap the mic to answer. Hands-free is paused.'; render(); return; }
    micBlocked = true; render(); return;
  }
  starting = false;
  if (!live(tok) || sess.shown || tab !== 'today') { stream.getTracks().forEach((t) => t.stop()); return; }
  stopAll();
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/aac'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [];
  let r;
  try { r = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch {
    stream.getTracks().forEach((t) => t.stop()); micBlocked = true; render(); return;
  }
  rec = r;
  r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (r.vad) r.vad.stop();
    if (rec === r) rec = null;
    clearInterval(cdTimer);
    if (r.discard || !live(tok)) return;
    // Finished before the countdown even ended: as fast as it gets.
    if (sess.count > 0) { sess.t0 = sess.onset || performance.now(); sess.count = 0; }
    // Silence: skip the server call. But if you tapped stop yourself, let the server listen anyway
    // (the detector can miss a quiet voice); an empty result asks again rather than grading a miss.
    if (r.vad && r.vad.ok && !r.vad.heard && !r.manual) { nothingHeard(); return; }
    transcribe(new Blob(chunks, { type: r.mimeType || type || 'audio/mp4' }), !!r.manual);
  };
  r.start();
  Object.assign(sess, { phase: 'rec', onset: 0, handsRec: auto, count: auto ? cnt : 0 });
  if (auto && !cnt) sess.t0 = performance.now();
  // Hands-free: the mic is already recording during the 3, 2, 1, so an early start is never cut off.
  clearInterval(cdTimer);
  if (auto && cnt) {
    cdTimer = setInterval(() => {
      if (!live(tok) || rec !== r) { clearInterval(cdTimer); return; }
      sess.count--;
      if (sess.count <= 0) { clearInterval(cdTimer); sess.count = 0; sess.t0 = performance.now(); render(); return; }
      // Update the number in place: redrawing the screen every second can swallow a tap on a phone.
      const m = document.querySelector('.mic.count');
      if (m) { m.textContent = sess.count; m.setAttribute('aria-label', `Starting in ${sess.count}`); } else render();
    }, 1000);
  }
  const extra = auto ? cnt * 1000 : 0;
  r.vad = listen(stream, {
    wait: extra + (card.base || cur().phase === 'learn' ? 7000 : 9000),
    alive: () => live(tok) && rec === r,
    onOnset: (t) => { sess.onset = t; },
    stopFn: () => stopRec(),
  });
  render();
  recTimer = setTimeout(() => stopRec(), 12000 + extra);
}
// discard: stop without checking the answer (leaving the screen, pausing).
// Tapping the countdown skips straight to "Speak now" (it used to stop the recording and grade a miss).
function goNow() {
  clearInterval(cdTimer);
  sess.count = 0;
  sess.t0 = performance.now();
  render();
}
function stopRec(discard) {
  clearTimeout(recTimer);
  if (discard) { clearInterval(cdTimer); if (sess) sess.count = 0; }
  if (rec && rec.state !== 'inactive') { if (discard) rec.discard = true; rec.stop(); }
  if (discard && sess && sess.phase === 'rec') sess.phase = null;
}
function nothingHeard() {
  if (cur().phase === 'learn') { learnResult('no', ''); return; }
  Object.assign(sess, { phase: null, heard: '', res: 'no', shown: true });
  render();
  auto();
}
// Shadowing a new line: a match moves on (by itself in hands-free); a miss plays the line again
// so you can retry (hands-free listens again once, then waits for you).
function learnResult(res, heard) {
  const tok = sess.tok;
  const c = BY[cur().id];
  Object.assign(sess, { phase: null, res, heard, tries: sess.tries + 1 });
  render();
  if (res === 'ok') echo(tok, 1);
  else say(c.target, handsOn() && sess.tries < 2 ? afterPrompt(tok) : null);
}
// Echo rounds after a correct shadow: the line plays, then a pause sized to the sentence for you to
// repeat it aloud. Not checked, so no extra speech-checking cost. With the first, checked attempt
// that makes three repetitions, as in FSI drills. Hands-free moves on when they finish.
const ECHOES = 2;
function echo(tok, n) {
  if (!live(tok)) return;
  const c = BY[cur().id];
  sess.echo = { n, turn: false };
  render();
  const t0 = performance.now();
  say(c.target, () => {
    if (!live(tok) || !sess.echo || sess.echo.n !== n) return;
    const heard = performance.now() - t0;
    const gap = Math.min(6000, Math.max(1500, heard * 1.3 + 400)); // time to say it back
    sess.echo.turn = true;
    render();
    setTimeout(() => {
      if (!live(tok) || !sess.echo || sess.echo.n !== n) return;
      if (n < ECHOES) { echo(tok, n + 1); return; }
      sess.echo = 'done';
      render();
      if (handsOn()) setTimeout(() => { if (live(tok) && handsOn()) learned(); }, 400);
    }, gap);
  });
}
async function transcribe(blob, manual = false) {
  if (!sess || sess.end) return;
  sess.phase = 'busy';
  render();
  const id = cur().id;
  try {
    const r = await fetch(`/api/stt?lang=${encodeURIComponent(C.speechLanguage)}`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-passcode': PASS },
      body: blob,
    });
    if (!sess || sess.end || cur().id !== id) return;
    if (r.status === 401) {
      PASS = ''; store.set(PASS_KEY, null); needPass = true;
      sess.phase = null;
      sess.micErr = 'Speech checking needs a passcode for this app. Enter it on the Today screen under Settings.';
      render();
      return;
    }
    if (r.status === 400) { sess.phase = null; sess.micErr = 'That recording was too short. Tap and speak again.'; render(); return; }
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    // Nothing recognisable in the recording (noise rather than words): ask again once instead of a miss.
    // A tap with nothing said is never a miss; the "Show answer instead" link is there to give up.
    if (!j.text && (!sess.retried || manual)) {
      sess.retried = true;
      sess.phase = null;
      sess.micErr = "Didn't catch that. Say it again.";
      render();
      if (handsOn()) setTimeout(() => { if (sess && !sess.end && cur().id === id && !sess.phase && !sess.shown) startRec(true, 0); }, 300);
      return;
    }
    if (cur().phase === 'learn') { learnResult(j.text ? checkSpoken(BY[id], j.text, j.reading) : 'no', j.text || ''); return; }
    sess.heard = j.text || '';
    sess.res = sess.heard ? checkSpoken(BY[id], sess.heard, j.reading) : 'no';
    if (sess.res === 'ok') {
      // Speed grading: right but slow comes back tomorrow, right and fast moves up the schedule.
      const lat = sess.onset && sess.t0 ? Math.max(0, sess.onset - sess.t0) : null;
      sess.lat = lat;
      sess.autoG = lat != null && lat > limitFor(BY[id], sess.handsRec) ? 'slow' : 'good';
      if (lat != null) sess.lats.push(lat);
    }
    sess.shown = true;
    sess.phase = null;
    render();
    auto();
  } catch {
    if (!sess || sess.end) return;
    sess.phase = null;
    sess.micErr = 'Speech checking could not reach the server. Try again, or show the answer and grade yourself.';
    render();
  }
}
async function savePasscode(v) {
  passErr = '';
  try {
    const r = await fetch('/api/stt', { headers: { 'x-passcode': v } });
    if (r.status === 204) { PASS = v; store.set(PASS_KEY, v); micBlocked = false; needPass = false; checkChat(); }
    else if (r.status === 401) passErr = 'That passcode isn’t right. Ask the person who shared the app with you.';
    else passErr = `The server answered with an error (${r.status}). Try again later.`;
  } catch {
    passErr = 'Could not reach the server. Check your connection and try again.';
  }
  render();
}

/* ---------- session ---------- */
let tab = 'today';
let sess = null;
let confirmReset = false;
let copied = false;
function allowance() { return Math.max(0, S.perDay - (S.newDay === today() ? S.newCount : 0)); }
function plan(nNew) {
  const t = today();
  const due = CARDS.filter((c) => S.cards[c.id] && S.cards[c.id].d <= t)
    .sort((a, b) => S.cards[a.id].d - S.cards[b.id].d).slice(0, REVIEW_CAP);
  const fresh = CARDS.filter((c) => !S.cards[c.id]).slice(0, nNew);
  return { due, fresh };
}
function start(nNew) {
  const p = plan(nNew);
  if (!p.due.length && !p.fresh.length) return;
  const q = p.due.map((c) => ({ id: c.id, phase: 'test' }))
    .concat(p.fresh.map((c) => ({ id: c.id, phase: c.kind === 'line' ? 'learn' : 'test' })));
  sess = { q, i: 0, total: q.length, done: new Set(), missed: new Set(), rev: p.due.length, neu: p.fresh.length, lats: [], paused: false, tok: 0 };
  resetCard();
  render();
  auto();
}
function resetCard() {
  Object.assign(sess, { shown: false, res: null, typed: '', heard: null, phase: null, micErr: '', t0: 0, onset: 0, lat: null, autoG: null, handsRec: false, count: 0, next: 0, tries: 0, echo: null, retried: false, tok: sess.tok + 1 });
}
function cur() { return sess.q[sess.i]; }
function countNew() { const t = today(); if (S.newDay !== t) { S.newDay = t; S.newCount = 0; } S.newCount++; }
function touchDay() { const t = today(); if (S.last !== t) { S.streak = S.last === t - 1 ? S.streak + 1 : 1; S.last = t; } }
function advance() {
  stopRec(true);
  stopNext();
  sess.i++;
  resetCard();
  if (sess.i >= sess.q.length) sess.end = true;
  render();
  auto();
}
function learned() {
  const id = cur().id;
  if (!S.cards[id]) { S.cards[id] = { b: 0, d: today(), n: 0 }; countNew(); }
  sess.q.splice(Math.min(sess.q.length, sess.i + 4), 0, { id, phase: 'test' }); // test 3 cards later
  touchDay(); save(); advance();
}
/* ---------- scheduling: FSRS ----------
   Each card keeps the old ladder fields (b box, d due day, n attempts) so the app still works if the
   FSRS library fails to load, and so a rollback to the old code loses nothing. FSRS adds f:
   s stability (days), k difficulty (1-10), st state, rp reviews, ls lapses, lr last review (ms).
   Days are whole local days, as everywhere else in the app. A miss stays due today and comes back in
   the same session, as before; FSRS then sets the next interval from the card's memory history,
   so a miss on a well-known card no longer sends it back to day one. Retention is set to 95% rather
   than the usual 90% because these are timed speaking drills: the goal is instant recall, not just
   eventual recall, so early intervals stay close to the old 1, 3, 7, 14 day ladder. */
const FS = (() => {
  try {
    const L = window.FSRS;
    return L ? { L, f: L.fsrs(L.generatorParameters({ request_retention: 0.95, maximum_interval: 180, enable_fuzz: true, enable_short_term: false })) } : null;
  } catch { return null; }
})();
const DAY = 86400000;
function dayOf(date) { return Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / DAY); }
function fsrsCard(c, now) {
  const { L, f } = FS;
  if (c && c.f) {
    return { ...L.createEmptyCard(now), due: now, stability: c.f.s, difficulty: c.f.k, state: c.f.st, reps: c.f.rp, lapses: c.f.ls, last_review: new Date(c.f.lr) };
  }
  // Progress from the old ladder: a card on box b was last passed about INT[b] days before it fell
  // due, so treat that interval as its stability. Box 0 (new or just missed) starts fresh.
  if (c && c.b > 0) {
    const lr = Math.min(now.getTime(), now.getTime() - (today() - c.d + INT[c.b]) * DAY);
    return { ...L.createEmptyCard(now), due: now, stability: INT[c.b], difficulty: 5, state: L.State.Review, reps: c.n || c.b, lapses: 0, last_review: new Date(lr) };
  }
  return L.createEmptyCard(now);
}
function fsrsNext(c, g, t) {
  if (!FS) return null;
  try {
    const now = new Date();
    const rating = { miss: FS.L.Rating.Again, slow: FS.L.Rating.Hard, good: FS.L.Rating.Good }[g];
    const out = FS.f.next(fsrsCard(c, now), now, rating).card;
    c.f = { s: +out.stability.toFixed(3), k: +out.difficulty.toFixed(3), st: out.state, rp: out.reps, ls: out.lapses, lr: now.getTime() };
    return Math.max(t + 1, dayOf(out.due));
  } catch (e) { console.error('FSRS scheduling failed', e); return null; }
}
function grade(g) {
  const id = cur().id;
  const t = today();
  let c = S.cards[id];
  if (!c) { c = { b: 0, d: t, n: 0 }; countNew(); }
  const next = fsrsNext(c, g, t);
  c.n++;
  if (g === 'miss') {
    c.b = 0; c.d = t; sess.missed.add(id);
    sess.q.splice(Math.min(sess.q.length, sess.i + 5), 0, { id, phase: 'test' }); // back 4 cards later
  } else {
    if (g === 'slow') { c.b = Math.max(1, c.b); c.d = t + 1; }
    else { c.b = Math.min(c.b + 1, 6); c.d = t + INT[c.b]; }
    if (next != null) c.d = next;
    sess.done.add(id);
  }
  S.cards[id] = c;
  touchDay(); save(); advance();
}
function auto() {
  if (!sess || sess.end) return;
  const st = cur();
  const c = BY[st.id];
  const tok = sess.tok;
  const nx = sess.q[sess.i + 1];
  if (nx) warm(BY[nx.id]);
  if (st.phase === 'learn') { say(c.target, afterPrompt(tok)); return; }
  if (sess.shown) {
    // Hands-free: after a correct answer, play it once more, then move on (a little later if it was slow,
    // so there is time to tap "Count as automatic").
    // Hands-free: after a correct answer the right sentence plays once more, then the Next button counts
    // down so there is time to repeat it aloud. Tapping Next moves on straight away.
    const go = handsOn() && sess.res === 'ok';
    say(c.target, go ? () => nextCountdown(tok) : null);
    return;
  }
  if (c.base) say(c.base, afterPrompt(tok));
  else { stopAll(); afterPrompt(tok)(); }
}
const NEXT_WAIT = 10; // seconds before hands-free moves on by itself after a correct answer
let nextTimer = 0;
function nextCountdown(tok) {
  if (!live(tok) || !handsOn()) return;
  clearInterval(nextTimer);
  sess.next = NEXT_WAIT;
  render();
  nextTimer = setInterval(() => {
    if (!live(tok) || !handsOn()) { stopNext(); if (live(tok)) render(); return; }
    sess.next--;
    if (sess.next <= 0) { stopNext(); grade(sess.autoG || 'good'); return; }
    render();
  }, 1000);
}
function stopNext() { clearInterval(nextTimer); if (sess) sess.next = 0; }
function togglePause() {
  sess.paused = !sess.paused;
  sess.micErr = '';
  if (sess.paused) { stopRec(true); stopNext(); stopAll(); render(); return; }
  unlockAudio();
  render();
  if (!sess.shown && !sess.phase) afterPrompt(sess.tok)();
}

/* ---------- conversation practice (DORMANT) ---------- */
// DORMANT (October 2026): switched off on purpose because it needs a paid Claude API key, and the
// owner chose not to add a cost beyond the existing ElevenLabs plan. checkChat() asks the server
// whether a key is set; without one, chatOn stays false, so the Talk tab and its Guide section never
// appear and nothing here runs. Kept so it can be turned on later (see api/chat.js and SETUP.md).
// A short role-play with an AI partner (Claude, via /api/chat) that only uses what you have studied.
let chatOn = false;
let talk = null;      // { u, msgs: [{ role: 'ai'|'me', text, en, rom, showEn }], phase, done, fb, fbBusy, err, micErr, typing, tok }
let talkUnit = null;  // unit chosen on the Talk screen
let talkSeq = 0;
let trec = null;
let trecTimer = 0;
const talkAudio = new Map(); // partner line -> recorded audio (data URL)
const TALK_TURNS = 6;

function checkChat() {
  fetch('/api/chat', { headers: PASS ? { 'x-passcode': PASS } : {} })
    .then((r) => { const on = r.status === 204; if (on !== chatOn) { chatOn = on; render(); } })
    .catch(() => {});
}
const startedUnits = () => U.map((u, ui) => ui).filter((ui) => CARDS.some((c) => c.u === ui && S.cards[c.id]));
const talkHands = () => !!(S.hands && talk && !talk.done && tab === 'talk' && speechOn() && document.visibilityState !== 'hidden');
const talkLive = (tok) => !!(talk && talk.tok === tok && !talk.done);
function talkVocab(u) {
  const out = [];
  U.slice(0, u + 1).forEach((unit) => {
    unit.dialogue.forEach((l) => out.push(R(l.target)));
    unit.drills.forEach((g) => g.items.forEach((it) => out.push(R(it.answers[0]))));
  });
  return [...new Set(out)].slice(-150);
}
async function chatCall(body) {
  const r = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-passcode': PASS },
    body: JSON.stringify({
      ...body,
      course: { name: C.name, variety: C.variety || '', rom: hasRom() },
      unit: { title: U[talk.u].title, en: U[talk.u].en || '' },
      vocab: talkVocab(talk.u),
      messages: talk.msgs.map((m) => ({ role: m.role, text: m.text })),
    }),
  });
  if (r.status === 401) { PASS = ''; store.set(PASS_KEY, null); needPass = true; throw new Error('passcode'); }
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
function startTalk(u) {
  unlockAudio();
  stopAll();
  talk = { u, msgs: [], phase: null, done: false, fb: null, fbBusy: false, err: '', micErr: '', typing: S.mode === 'type' || !speechOn(), tok: ++talkSeq };
  talkTurn();
}
async function talkTurn() {
  const tok = talk.tok;
  Object.assign(talk, { phase: 'ai', err: '' });
  render();
  try {
    const j = await chatCall({ mode: 'turn', voice: C.voice || '' });
    if (!talk || talk.tok !== tok) return;
    if (j.audio) talkAudio.set(j.say, `data:audio/mpeg;base64,${j.audio}`);
    talk.msgs.push({ role: 'ai', text: j.say, en: j.en || '', rom: j.rom || '', showEn: false });
    talk.phase = null;
    if (j.done) endTalk();
    render();
    say(j.say, () => { if (talkLive(tok) && talkHands() && !talk.phase) setTimeout(() => { if (talkLive(tok) && talkHands() && !talk.phase) startTalkRec(true); }, 150); });
  } catch (e) {
    if (!talk || talk.tok !== tok) return;
    talk.phase = null;
    talk.err = e.message === 'passcode' ? 'This app needs a passcode. Enter it on the Today screen under Settings.' : 'Your partner could not answer just now.';
    render();
  }
}
function addMine(text) {
  if (!talk || talk.done || talk.phase === 'ai') return;
  talk.msgs.push({ role: 'me', text });
  talk.micErr = '';
  talkTurn();
}
function endTalk() {
  stopTalkRec(true);
  talk.done = true;
  if (!talk.msgs.some((m) => m.role === 'me')) return;
  const tok = talk.tok;
  talk.fbBusy = true;
  chatCall({ mode: 'feedback' })
    .then((j) => { if (talk && talk.tok === tok) { talk.fb = j; talk.fbBusy = false; render(); } })
    .catch(() => { if (talk && talk.tok === tok) { talk.fbBusy = false; talk.fb = { error: true }; render(); } });
}
async function startTalkRec(auto = false) {
  if (!talk || talk.done || talk.phase || starting) return;
  const tok = talk.tok;
  starting = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
    starting = false;
    if (auto && talkLive(tok)) { talk.micErr = 'Tap the mic to answer.'; render(); return; }
    micBlocked = true; render(); return;
  }
  starting = false;
  if (!talkLive(tok) || talk.phase || tab !== 'talk') { stream.getTracks().forEach((t) => t.stop()); return; }
  stopAll();
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/aac'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [];
  let r;
  try { r = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch {
    stream.getTracks().forEach((t) => t.stop()); micBlocked = true; render(); return;
  }
  trec = r;
  r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (r.vad) r.vad.stop();
    if (trec === r) trec = null;
    if (r.discard || !talkLive(tok)) return;
    if (r.vad && r.vad.ok && !r.vad.heard) { talk.phase = null; talk.micErr = 'Nothing was heard. Tap the mic and try again.'; render(); return; }
    talkTranscribe(new Blob(chunks, { type: r.mimeType || type || 'audio/mp4' }), tok);
  };
  r.start();
  Object.assign(talk, { phase: 'rec', micErr: '' });
  // Longer limits than drills: a conversational answer can take a moment to plan.
  r.vad = listen(stream, { wait: 12000, pauseMs: 1300, alive: () => talkLive(tok) && trec === r, stopFn: () => stopTalkRec() });
  render();
  trecTimer = setTimeout(() => stopTalkRec(), 20000);
}
function stopTalkRec(discard) {
  clearTimeout(trecTimer);
  if (trec && trec.state !== 'inactive') { if (discard) trec.discard = true; trec.stop(); }
  if (discard && talk && talk.phase === 'rec') talk.phase = null;
}
async function talkTranscribe(blob, tok) {
  talk.phase = 'busy';
  render();
  try {
    const r = await fetch(`/api/stt?lang=${encodeURIComponent(C.speechLanguage)}`, {
      method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-passcode': PASS }, body: blob,
    });
    if (!talkLive(tok)) return;
    if (r.status === 401) { PASS = ''; store.set(PASS_KEY, null); needPass = true; throw new Error('passcode'); }
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    talk.phase = null;
    if (!j.text) { talk.micErr = 'Nothing was heard. Tap the mic and try again.'; render(); return; }
    addMine(j.text);
  } catch {
    if (!talkLive(tok)) return;
    talk.phase = null;
    talk.micErr = 'Could not check that recording. Try again, or type your reply.';
    render();
  }
}

/* ---------- views ---------- */
function seg(name, opts, val) {
  return `<div class="seg" role="group">${opts.map((o) => `<button data-act="set" data-k="${name}" data-v="${o[0]}" aria-pressed="${String(val) === String(o[0])}">${esc(o[1])}</button>`).join('')}</div>`;
}
function options() {
  let h = '<div class="opts">'
    + `<div class="opt"><span class="lbl">Answer by</span>${seg('mode', [['speak', 'Speaking'], ['type', 'Typing']], S.mode)}</div>`
    + (S.mode === 'speak' ? `<div class="opt"><span class="lbl">Hands-free</span>${seg('hands', [['true', 'On'], ['false', 'Off']], S.hands)}</div>` : '')
    + `<div class="opt"><span class="lbl">Voice speed</span>${seg('slow', [['false', 'Normal'], ['true', 'Slow']], S.slow)}</div>`;
  if (C.variants) h += `<div class="opt"><span class="lbl">${esc(C.variants.label || 'Form')}</span>${seg('variant', C.variants.options.map((o) => [o.id, o.label]), variant().id)}</div>`;
  if (hasRom()) h += `<div class="opt"><span class="lbl">${esc(C.romanization || 'Pronunciation')}</span>${seg('showRom', [['true', 'Show'], ['false', 'Hide']], showRom())}</div>`;
  h += `<div class="opt"><span class="lbl">New items a day</span>${seg('perDay', [[5, '5'], [10, '10'], [15, '15'], [20, '20']], S.perDay)}</div>`;
  return h + '</div>';
}
const hasRom = () => CARDS.some((c) => c.rom);
function vSpeech() {
  if (S.mode !== 'speak') return '';
  if (!micSupported()) return '<p class="muted small">This browser can’t record audio, so you’ll grade yourself.</p>';
  if (!needPass) return `<p class="muted small">Speech checking is on.${micBlocked ? ' The microphone is blocked right now; allow it in your browser settings.' : ''}</p>`;
  return '<form id="pf" class="pass" autocomplete="off"><label class="lbl" for="pass">Passcode for speech checking</label>'
    + '<div class="row"><input type="password" id="pass" autocomplete="current-password"><button class="btn ghost" type="submit">Turn on</button></div>'
    + `${passErr ? `<p class="err">${esc(passErr)}</p>` : '<p class="muted small">This copy of the app asks for a passcode. Get it from the person who shared it. Without it, you say the answer aloud and grade yourself.</p>'}</form>`;
}
function vHome() {
  const p = plan(allowance());
  const n = p.due.length + p.fresh.length;
  const left = newLeft();
  const mins = Math.max(1, Math.round((p.due.length * 15 + p.fresh.length * 40) / 60));
  let h = `<section class="sheet"><p class="lbl">Today · ${esc(C.name)}</p>`;
  if (n) {
    h += `<h1>${p.due.length ? 'Review, then new material' : 'Start with the next dialogue'}</h1>`
      + `<div class="stats"><div><b>${p.due.length}</b><span>reviews due</span></div><div><b>${p.fresh.length}</b><span>new items</span></div><div><b>${mins}</b><span>minutes, roughly</span></div></div>`
      + '<button class="btn wide" data-act="start" data-primary>Start session</button>';
  } else {
    h += `<h1>Nothing is due right now</h1><p class="muted">${left ? "You’ve finished today's new items. Reviews come back tomorrow." : 'You’ve learned everything in the course. Reviews keep coming back on schedule.'}</p>`
      + (left ? '<button class="btn ghost wide" data-act="more">Add 5 more new items</button>' : '');
  }
  h += `<p class="muted small">Streak: ${S.streak}${S.streak === 1 ? ' day' : ' days'} · ${Object.keys(S.cards).length} of ${CARDS.length} items started</p></section>`;
  h += `<section class="sheet"><p class="lbl">Settings</p>${options()}${vSpeech()}</section>`;
  return h;
}
function vCue(c) {
  if (!c.cue) return '';
  const extra = [c.cueRom && showRom() ? RR(c.cueRom) : '', c.cueEn].filter(Boolean).join(' · ');
  return `<p class="cue"><span>${esc(R(c.cue))}</span>${extra ? `<em>${esc(extra)}</em>` : ''}</p>`;
}
// Next button; in hands-free it shows the seconds left and fills as it counts down.
function nextBtn(g, cls) {
  const n = sess.next || 0;
  const fill = n ? ` style="--fill:${Math.round(((NEXT_WAIT - n) / NEXT_WAIT) * 100)}%"` : '';
  return `<button class="btn${cls}${n ? ' counting' : ''}" data-act="grade" data-g="${g}" data-primary${fill}>Next${n ? ` <span class="secs">${n}</span>` : ''}</button>`
    + (n ? '<p class="muted small center">Repeat it aloud. Moving on when the timer ends.</p>' : '');
}
// The round record button. ph: null (ready), 'rec' (listening) or 'busy' (checking).
function micHtml(ph = sess.phase, err = sess.micErr, idle = handsOn() ? 'Listen to the prompt. A countdown follows.' : 'Tap and speak', act = 'mic') {
  const own = act === 'mic' && sess;
  const count = own && ph === 'rec' ? sess.count : 0;
  const recLabel = count ? 'Get ready · tap to skip' : own && sess.handsRec ? 'Speak now' : 'Listening… stops when you pause';
  let btn;
  if (ph === 'busy') btn = `<button class="mic busy" disabled aria-label="Checking">${SPIN}</button><p class="mic-label muted">Checking…</p>`;
  else if (count) btn = `<button class="mic count" data-act="${act}" data-primary aria-label="Starting in ${count}">${count}</button><p class="mic-label" aria-live="assertive">${recLabel}</p>`;
  else btn = `<button class="mic${ph === 'rec' ? ' rec' : ''}" data-act="${act}" data-primary aria-label="${ph === 'rec' ? 'Stop recording' : 'Record'}">${ph === 'rec' ? STOP : MIC}</button><p class="mic-label" aria-live="polite">${ph === 'rec' ? recLabel : idle}</p>`;
  return `<div class="mic-wrap">${btn}</div>${err ? `<p class="err">${esc(err)}</p>` : ''}`;
}
function vSession() {
  const st = cur();
  const c = BY[st.id];
  const u = U[c.u];
  let h = `<div class="bar"><i style="width:${Math.round((sess.done.size / sess.total) * 100)}%"></i></div>`
    + `<div class="meta"><span>${esc(c.label)} · ${esc(u.en || u.title)}</span><span>${sess.done.size} / ${sess.total}</span></div><section class="sheet">`;
  const listenBtn = `<button class="btn ghost" data-act="say" data-t="${esc(c.target)}">${PLAY} Listen</button>`;
  if (st.phase === 'learn' && speechOn()) {
    // Shadowing: say the new line and the app checks it.
    h += `<p class="how">New line. Listen, then say it. Copy the rhythm as closely as you can.</p><p class="who">${esc(c.who)}</p>`
      + `<p class="es" lang="${esc(C.lang)}">${esc(R(c.target))}</p>${romLine(c.rom)}<p class="en">${esc(c.en)}</p>`;
    if (sess.res === 'ok') {
      const e = sess.echo;
      const step = e && e !== 'done'
        ? `<p class="echo${e.turn ? ' turn' : ''}" aria-live="assertive">${e.turn ? 'Your turn: say it' : 'Listen'} <span>${e.n} of ${ECHOES}</span></p>`
        : '<p class="muted small">Three times. Nicely done.</p>';
      h += `<div class="answer"><p class="verdict v-ok">Matches</p><p class="muted small">Now repeat after the audio.</p>${step}</div>`
        + `<div class="row">${e === 'done' ? listenBtn : ''}<button class="btn${e === 'done' ? '' : ' ghost'}" data-act="learned" data-primary>${e === 'done' ? 'Next' : 'Skip'}</button></div>`;
    } else {
      if (sess.res === 'no') {
        h += `<div class="answer"><p class="verdict v-no">Not quite</p><p class="muted">You said: ${sess.heard ? esc(sess.heard) : '(nothing was heard)'}</p>`
          + '<p class="muted small">Listen again and have another go.</p></div>';
      }
      h += micHtml() + `<div class="row" style="justify-content:center">${sess.phase ? '' : listenBtn}<button class="btn link" data-act="learned">Continue without checking</button></div>`;
    }
  } else if (st.phase === 'learn') {
    h += `<p class="how">New line. Listen, then say it aloud three times.</p><p class="who">${esc(c.who)}</p>`
      + `<p class="es" lang="${esc(C.lang)}">${esc(R(c.target))}</p>${romLine(c.rom)}<p class="en">${esc(c.en)}</p>`
      + `<div class="row">${listenBtn}<button class="btn" data-act="learned" data-primary>I said it three times</button></div>`;
  } else {
    h += `<p class="how">${esc(c.kind === 'line' ? C.sayIt : c.how)}</p>`;
    if (c.base) {
      h += `<p class="es" lang="${esc(C.lang)}">${esc(R(c.base))} <button class="play" data-act="say" data-t="${esc(c.base)}" aria-label="Play the sentence">${PLAY}</button></p>`
        + romLine(c.baseRom) + (c.baseEn ? `<p class="en small">${esc(c.baseEn)}</p>` : '') + vCue(c);
    } else {
      h += `<p class="enq">${esc(c.en)}</p>`;
    }
    if (!sess.shown) {
      if (S.mode === 'type') {
        const keys = C.keys || [];
        h += `<form id="f" autocomplete="off"><input type="text" id="ans" aria-label="Your answer" autocapitalize="off" autocorrect="off" spellcheck="false" lang="${esc(C.lang)}">`
          + (keys.length ? `<div class="keys">${keys.map((k) => `<button type="button" data-act="key" data-t="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : '')
          + (C.noSpaces || !keys.length ? `<p class="muted small">Type in ${esc(C.name)} script. If your keyboard can't, add a ${esc(C.name)} keyboard in your device settings or switch to Speaking.</p>` : '')
          + '<div class="row"><button class="btn" type="submit">Check</button><button class="btn link" type="button" data-act="reveal">I don’t know</button></div></form>';
      } else if (speechOn()) {
        h += micHtml();
        if (!sess.phase) h += '<div class="row" style="justify-content:center"><button class="btn link" data-act="reveal">Show answer instead</button></div>';
      } else {
        const why = sess.micErr || speechWhy();
        h += `<p class="hint">Say your answer out loud first.</p>${why ? `<p class="muted small">${esc(why)}</p>` : ''}<button class="btn wide" data-act="reveal" data-primary>Show answer</button>`;
      }
    } else {
      h += '<div class="answer">';
      if (sess.res) {
        const secs = sess.lat != null ? `${(sess.lat / 1000).toFixed(1)} s` : '';
        const slow = sess.res === 'ok' && sess.autoG === 'slow';
        const v = slow ? `Correct, but slow · ${secs}`
          : { ok: `Correct${secs ? ` · ${secs}` : ''}`, accent: 'Right words. Check the accents.', no: 'Not yet' }[sess.res];
        h += `<p class="verdict v-${slow ? 'accent' : sess.res}">${esc(v)}</p>`;
        if (slow) h += '<p class="muted small">It comes back tomorrow so it gets faster.</p>';
        if (sess.heard !== null) h += `<p class="muted">You said: ${sess.heard ? esc(sess.heard) : '(nothing was heard)'}</p>`;
        else if (sess.res !== 'ok' && sess.typed) h += `<p class="muted">You wrote: ${esc(sess.typed)}</p>`;
      }
      h += `<p class="es" lang="${esc(C.lang)}">${esc(R(c.target))} <button class="play" data-act="say" data-t="${esc(c.target)}" aria-label="Play the answer">${PLAY}</button></p>${romLine(c.rom)}`;
      if (c.kind === 'line') h += `<p class="who">${esc(c.who)}</p>`;
      h += '</div>';
      if (sess.res === 'ok' && sess.autoG === 'slow') h += `<div class="row">${nextBtn('slow', '')}<button class="btn link" data-act="grade" data-g="good">Count as automatic</button></div>`;
      else if (sess.res === 'ok' || sess.res === 'accent') h += nextBtn('good', ' wide');
      else if (sess.res === 'no') h += '<div class="row"><button class="btn" data-act="grade" data-g="miss" data-primary>Next</button><button class="btn link" data-act="grade" data-g="good">Count it as correct</button></div>';
      else h += '<div class="grades"><button class="g-miss" data-act="grade" data-g="miss">Missed<small>again today</small></button><button class="g-slow" data-act="grade" data-g="slow">Slow<small>tomorrow</small></button><button class="g-good" data-act="grade" data-g="good">Automatic<small>later</small></button></div>';
    }
  }
  const pause = S.hands && S.mode === 'speak' && speechOn()
    ? `<button class="btn link" data-act="pause">${sess.paused ? 'Resume hands-free' : 'Pause hands-free'}</button>` : '';
  h += `</section><div class="row"><button class="btn link" data-act="quit">End session</button>${pause}</div>`;
  return h;
}
function vEnd() {
  const left = newLeft();
  const t = today();
  const tom = CARDS.filter((c) => S.cards[c.id] && S.cards[c.id].d <= t + 1).length;
  return `<section class="sheet"><p class="lbl">Session complete</p><h1>${esc(C.doneMessage || 'Well done. See you tomorrow.')}</h1>`
    + `<div class="stats"><div><b>${sess.rev}</b><span>reviews</span></div><div><b>${sess.neu}</b><span>new items</span></div><div><b>${sess.missed.size}</b><span>needed a repeat</span></div></div>`
    + `<p class="muted">${tom} items will be due by tomorrow. Streak: ${S.streak}${S.streak === 1 ? ' day' : ' days'}.</p>`
    + (sess.lats.length ? `<p class="muted">Average time to start answering: ${(sess.lats.reduce((a, b) => a + b, 0) / sess.lats.length / 1000).toFixed(1)} s across ${sess.lats.length} spoken answers.</p>` : '')
    + `<div class="row"><button class="btn" data-act="home" data-primary>Done</button>${left ? '<button class="btn ghost" data-act="more">Add 5 more new items</button>' : ''}</div></section>`;
}
function vCourse() {
  let h = '';
  U.forEach((u, ui) => {
    const cs = CARDS.filter((c) => c.u === ui);
    const seen = cs.filter((c) => S.cards[c.id]).length;
    h += `<details${ui === 0 ? ' open' : ''}><summary><span>Unit ${ui + 1} · <span lang="${esc(C.lang)}">${esc(u.title)}</span> <span class="muted" style="font-weight:400">${esc(u.en || '')}</span></span><small>${seen} / ${cs.length} started</small></summary><div class="dbody">`
      + `<div class="row"><button class="btn ghost" data-act="dlg" data-u="${ui}">${PLAY} Play the dialogue</button>${rpSpeakers(ui).length === 2 ? rpSpeakers(ui).map((sp) => `<button class="btn ghost" data-act="rp-start" data-u="${ui}" data-s="${esc(sp)}">Role-play as ${esc(sp)}</button>`).join('') : ''}</div><ol class="dlg">`
      + u.dialogue.map((l) => `<li><button class="play" data-act="say" data-t="${esc(l.target)}" aria-label="Play this line">${PLAY}</button><div><p class="who">${esc(l.speaker)}</p><p class="l-es" lang="${esc(C.lang)}">${esc(R(l.target))}</p>${romLine(l.rom, 'l-rom')}<p class="l-en">${esc(l.en)}</p></div></li>`).join('')
      + `</ol>${u.note ? `<p class="note">${noteHtml(u.note)}</p>` : ''}</div></details>`;
  });
  h += `<div class="row">${confirmReset
    ? `<span class="muted">Erase all ${esc(C.name)} progress on this device?</span><button class="btn" data-act="reset">Erase</button><button class="btn ghost" data-act="noreset">Cancel</button>`
    : '<button class="btn link" data-act="askreset">Reset progress</button>'}</div>`;
  return h;
}
function vPick() {
  let h = '<section class="sheet"><p class="lbl">Choose a language</p><h1>What do you want to learn?</h1><p class="muted">You can switch any time. Each language keeps its own progress.</p></section><div class="langs">';
  for (const c of INDEX) {
    const st = loadState(c.id);
    const started = Object.keys(st.cards).length;
    h += `<button class="lang${C && C.id === c.id ? ' on' : ''}" data-act="pick" data-id="${esc(c.id)}">`
      + `<span class="lang-top"><b>${esc(c.name)}</b>${c.nativeName ? `<span class="native">${esc(c.nativeName)}</span>` : ''}</span>`
      + `${c.variety ? `<span class="muted small">${esc(c.variety)} · ${c.units} units</span>` : `<span class="muted small">${c.units} units</span>`}`
      + `${c.description ? `<span class="small">${esc(c.description)}</span>` : ''}`
      + `${started ? `<span class="pill">${started} items started</span>` : ''}</button>`;
  }
  h += '</div><p class="muted small center">Want another language? See the <button class="btn link inline" data-tab="guide">Guide</button>.</p>';
  return h;
}
function vGuide() {
  return `<section class="sheet guide"><p class="lbl">Guide</p><h1>How to use Autopilot</h1>
<p>Autopilot teaches the way US diplomats are trained: you memorize short real-life dialogues, then repeat drills until the answer comes out on autopilot, without thinking. About 10 to 15 minutes a day works best.</p>
<h2>Your daily session</h2>
<ol>
<li><b>Start session</b> on the Today screen. It mixes reviews that are due with a few new items.</li>
<li><b>Role-play</b> on the Course tab: take one speaker's part in a unit's dialogue and say your lines from memory while the app plays the other person. English stays hidden unless you ask for a hint.</li>
<li><b>Sounds</b> (where a course has them) trains your ear on pairs of words that differ by one sound, such as pero and perro. Do it early: it is easier to say a sound once you can hear it.</li>
<li><b>New line</b> cards: listen, then say the line. In Speaking mode the app checks it; if it doesn't match, listen again and have another go. Once it matches, the line plays twice more with a pause after each for you to repeat it, so you say every new line three times.</li>
<li><b>Drill</b> cards: change a sentence (swap in a word, make it negative) or translate from English. Answer out loud before you check.</li>
<li>Items you miss come back a few cards later. Items you know come back later, timed to just before you would forget them: sooner for items you find hard, much later for ones you know well.</li>
<li>Speed counts. In hands-free, a spoken answer is <b>automatic</b> if you start talking within about 1.5 seconds of the countdown ending (starting early is fine). When you tap the mic yourself, the allowance is about 3.5 seconds from the prompt, or 4.5 seconds when you have to read English first. Correct but slower answers come back tomorrow so they get faster.</li>
</ol>
${chatOn ? `<h2>Talk</h2>
<p>The <b>Talk</b> tab is a short role-play with an AI partner who only uses what you have studied so far. Answer out loud (or type), tap any of its lines to see the English, and get a few friendly pointers at the end. It's practice for real conversation, so don't worry about mistakes.</p>
` : ''}<h2>Make it fit you</h2>
<ul>
<li><b>Language:</b> pick it from the menu at the top right. Each language keeps its own progress.</li>
<li><b>Answer by:</b> Speaking (the app listens and checks you) or Typing.</li>
<li><b>Hands-free</b> (Speaking only, on by default): after the prompt, a 3, 2, 1 countdown tells you when to speak. The app stops listening when you go quiet. After a correct answer it plays the sentence again and gives you 10 seconds to repeat it before moving on; tap Next to go sooner. No tapping. Pause it from the bottom of the card, or turn it off here.</li>
<li><b>Voice speed:</b> Slow plays everything at three-quarter speed.</li>
<li><b>Polite form</b> (Thai): pick Male (khráp) or Female (khâ). Every sentence and recording switches to match.</li>
<li><b>Pronunciation:</b> show or hide the spelling in Latin letters under each sentence. Hide it once you can read the script.</li>
<li><b>New items a day:</b> 5 for a light pace, 20 if your trip is soon.</li>
</ul>
<h2>Speech checking</h2>
<p>In Speaking mode, tap the round button, say your answer and tap again. Your browser asks for the microphone the first time; tap Allow. If the Today screen asks for a passcode, get it from the person who shared the app. To use it like an app, add it to your home screen from the browser's Share or menu button.</p>
<h2>Add a new language or topic</h2>
<ol>
<li>Tap <b>Copy the course prompt</b> below.</li>
<li>Open <a href="https://claude.ai" target="_blank" rel="noopener">Claude</a>, paste it, and replace the first lines with what you want, for example: "Japanese, for a two-week trip to Tokyo, I'm a complete beginner."</li>
<li>Claude writes a course file. Save it with the name it gives you, such as <code>ja.json</code>.</li>
<li>Send the file to the person who runs this app. They upload it to the <code>courses</code> folder on GitHub and the app makes the recordings and adds it to the language list within a few minutes.</li>
</ol>
<div class="row"><button class="btn" data-act="copyprompt">${copied ? 'Copied' : 'Copy the course prompt'}</button><a class="btn ghost" href="/course-prompt.txt" target="_blank" rel="noopener">View it</a></div>
<h2>Run your own copy</h2>
<p>Want your own version, with your own languages and your own voice? It's free to host and takes about 30 minutes with no coding. Follow the step-by-step <a href="${REPO}/blob/main/SETUP.md" target="_blank" rel="noopener">setup guide</a>.</p>
<p class="muted small">Courses are written with AI help and have not all been checked by native speakers. If a sentence sounds wrong to a native speaker, trust them.</p>
</section>`;
}
function vTalk() {
  if (!talk) {
    const avail = startedUnits();
    let h = '<section class="sheet"><p class="lbl">Conversation practice</p><h1>Talk it through</h1>'
      + `<p class="muted">A short role-play with an AI partner who only uses what you have studied. About ${TALK_TURNS} replies from you, then a few friendly pointers. Tap any line to see the English.</p>`;
    if (!avail.length) return `${h}<p>Learn the first dialogue on the Today screen to unlock this.</p></section>`;
    const u = avail.includes(talkUnit) ? talkUnit : avail[avail.length - 1];
    h += '<label class="opt"><span class="lbl">Scene</span><select id="tunit" class="sel">'
      + avail.map((ui) => `<option value="${ui}"${ui === u ? ' selected' : ''}>Unit ${ui + 1} · ${esc(U[ui].en || U[ui].title)}</option>`).join('')
      + `</select></label><p class="muted small">Uses everything from Unit 1 to Unit ${u + 1}.${speechOn() ? (S.hands ? ' Hands-free is on, so just talk.' : ' Tap the mic to answer, or type.') : ' You will type your replies.'}</p>`
      + `<button class="btn wide" data-act="talk-start" data-u="${u}" data-primary>Start the conversation</button></section>`;
    return h;
  }
  const mine = talk.msgs.filter((m) => m.role === 'me').length;
  let h = `<div class="meta"><span>Unit ${talk.u + 1} · ${esc(U[talk.u].en || U[talk.u].title)}</span><span>${talk.done ? 'Finished' : `Reply ${Math.min(mine + 1, TALK_TURNS)} of ${TALK_TURNS}`}</span></div><section class="sheet chat">`;
  talk.msgs.forEach((m, i) => {
    if (m.role === 'ai') {
      h += `<div class="bub ai"><button class="play" data-act="say" data-t="${esc(m.text)}" aria-label="Play this line">${PLAY}</button>`
        + `<button class="bub-body" data-act="talk-en" data-i="${i}" aria-expanded="${m.showEn}"><span class="l-es" lang="${esc(C.lang)}">${esc(m.text)}</span>`
        + (m.rom && showRom() ? `<span class="l-rom">${esc(m.rom)}</span>` : '')
        + (m.showEn ? `<span class="l-en">${esc(m.en || '(no translation)')}</span>` : '<span class="tap">Tap for English</span>')
        + '</button></div>';
    } else {
      h += `<div class="bub me"><span lang="${esc(C.lang)}">${esc(m.text)}</span></div>`;
    }
  });
  if (talk.phase === 'ai') h += `<div class="bub ai typing" aria-label="Your partner is answering"><i></i><i></i><i></i></div>`;
  if (talk.err) h += `<p class="err">${esc(talk.err)}</p><div class="row"><button class="btn" data-act="talk-retry">Try again</button></div>`;
  if (!talk.done && !talk.err) {
    if (talk.typing) {
      const keys = C.keys || [];
      h += `<form id="tf" autocomplete="off"><input type="text" id="tans" aria-label="Your reply" autocapitalize="off" spellcheck="false" lang="${esc(C.lang)}"${talk.phase === 'ai' ? ' disabled' : ''}>`
        + (keys.length ? `<div class="keys">${keys.map((k) => `<button type="button" data-act="key" data-t="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : '')
        + `<div class="row"><button class="btn" type="submit"${talk.phase === 'ai' ? ' disabled' : ''}>Send</button>${speechOn() ? '<button class="btn link" type="button" data-act="talk-type">Speak instead</button>' : ''}</div></form>`;
    } else if (talk.phase !== 'ai') {
      h += micHtml(talk.phase, talk.micErr, talkHands() ? 'Listening starts after your partner speaks.' : 'Tap and answer', 'talk-mic')
        + (talk.phase ? '' : '<div class="row" style="justify-content:center"><button class="btn link" data-act="talk-type">Type instead</button></div>');
    }
  }
  h += '</section>';
  if (talk.done) {
    h += '<section class="sheet"><p class="lbl">How it went</p>';
    if (!mine) h += '<p class="muted">No replies this time.</p>';
    else if (talk.fbBusy) h += '<p class="muted">Putting your feedback together…</p>';
    else if (!talk.fb || talk.fb.error) h += '<p class="muted">Feedback isn’t available right now, but the practice still counts.</p>';
    else {
      if (talk.fb.good) h += `<p><b>Nice:</b> ${esc(talk.fb.good)}</p>`;
      if (talk.fb.fixes && talk.fb.fixes.length) {
        h += '<ul class="fixes">' + talk.fb.fixes.map((f) => `<li><span class="muted">${esc(f.said)}</span><span class="better" lang="${esc(C.lang)}">${esc(f.better)}</span>${f.why ? `<span class="small muted">${esc(f.why)}</span>` : ''}</li>`).join('') + '</ul>';
      } else h += '<p class="muted">No mistakes worth flagging.</p>';
      if (talk.fb.tip) h += `<p><b>Next time:</b> ${esc(talk.fb.tip)}</p>`;
    }
    h += `<div class="row"><button class="btn" data-act="talk-start" data-u="${talk.u}" data-primary>Talk again</button><button class="btn ghost" data-act="talk-close">Done</button></div></section>`;
  } else {
    h += `<div class="row"><button class="btn link" data-act="talk-finish">${mine ? 'Finish and get feedback' : 'End'}</button></div>`;
  }
  return h;
}
function vHeader() {
  const nav = [['today', 'Today'], ...(SETS().length ? [['sounds', 'Sounds']] : []), ['course', 'Course'], ...(chatOn && C ? [['talk', 'Talk']] : []), ['guide', 'Guide']]
    .map(([k, l]) => `<button data-tab="${k}" aria-current="${tab === k ? 'page' : 'false'}">${l}</button>`).join('');
  $('#nav').innerHTML = nav;
  const sel = $('#langsel');
  sel.innerHTML = (C ? '' : '<option value="" selected disabled>Choose language</option>')
    + INDEX.map((c) => `<option value="${esc(c.id)}"${C && C.id === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
}
function render() {
  vHeader();
  let html;
  if (tab === 'guide') html = vGuide();
  else if (tab === 'pick' || !C) html = vPick();
  else if (tab === 'course') html = rp ? vRoleplay() : vCourse();
  else if (tab === 'sounds') html = SETS().length ? vSounds() : vHome();
  else if (tab === 'talk') html = chatOn ? vTalk() : vHome();
  else html = !sess ? vHome() : sess.end ? vEnd() : vSession();
  $('#view').innerHTML = html;
  const f = $('#ans') || $('[data-primary]');
  if (f && sess && tab === 'today') { try { f.focus({ preventScroll: true }); } catch {} }
  if (tab === 'talk' && talk) {
    const t = $('#tans');
    if (t && !t.disabled) { try { t.focus({ preventScroll: true }); } catch {} }
    const last = $('#view .chat .bub:last-of-type');
    if (last) last.scrollIntoView({ block: 'nearest' });
  }
}

/* ---------- switching language ---------- */
async function openCourse(id) {
  try {
    const [course, manifest] = await Promise.all([
      fetch(`/courses/${id}.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(`/audio/${id}/manifest.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { files: {} })).catch(() => ({ files: {} })),
    ]);
    stopRec(true); stopTalkRec(true); stopAll();
    talk = null; talkUnit = null; talkAudio.clear(); snd = null; rpStop(true); rp = null;
    buildCards(course);
    AUDIO = manifest && manifest.files ? manifest : { files: {} };
    S = loadState(id);
    if (C.variants && !C.variants.options.some((o) => o.id === S.variant)) S.variant = C.variants.options[0].id;
    store.set(COURSE_KEY, id);
    try { history.replaceState(null, '', `#${id}`); } catch {}
    sess = null;
    tab = 'today';
    pickVoice();
    $('#audio-note').textContent = Object.keys(AUDIO.files).length ? '' : `Recorded ${C.name} audio isn’t ready yet, so your device’s voice is used for now.`;
    document.title = `Autopilot · ${C.name}`;
  } catch {
    $('#view').innerHTML = '<section class="sheet"><p class="err">That course could not be loaded. Check your connection and try again.</p></section>';
    return;
  }
  render();
}

/* ---------- role-play: perform a unit's dialogue from memory ----------
   You take one speaker's part; the app plays the other from the recorded audio. Your lines are
   checked like dialogue cards, but rounds sit outside the review queue and change no schedules.
   English is hidden: a hint shows it for one line at a time. Free to run apart from speech
   checking of your own lines, which drills use too. */
let rp = null; // { u, me, i, turn: 'them'|'me'|'done', phase, res, said, hint, typing, right, misses, err, tok, auto }
let rpRec = null;
let rpTimer = 0;
const rpLines = () => U[rp.u].dialogue;
const rpCard = (i = rp.i) => BY[`${U[rp.u].id}.d${i}`];
const rpLive = (tok) => rp && rp.tok === tok && tab === 'course';
function rpSpeakers(ui) { return [...new Set(U[ui].dialogue.map((l) => l.speaker))]; }
function rpStart(ui, me) {
  rpStop(true);
  stopAll();
  rp = { u: ui, me, i: 0, turn: null, phase: null, res: null, said: '', hint: false, typing: !speechOn(), right: 0, misses: [], err: '', tok: (rp ? rp.tok : 0) + 1, auto: false };
  window.scrollTo(0, 0);
  rpAdvance();
}
function rpAdvance() {
  if (!rp) return;
  const tok = rp.tok;
  Object.assign(rp, { res: null, said: '', hint: false, phase: null, err: '' });
  if (rp.i >= rpLines().length) { rp.turn = 'done'; stopAll(); render(); return; }
  const line = rpLines()[rp.i];
  if (line.speaker !== rp.me) {
    rp.turn = 'them';
    render();
    say(line.target, () => { if (!rpLive(tok)) return; setTimeout(() => { if (rpLive(tok)) { rp.i++; rpAdvance(); } }, 400); });
    return;
  }
  rp.turn = 'me';
  render();
  if (rp.auto && !rp.typing && speechOn()) rpRecStart(true);
}
function rpAnswer(text, spoken) {
  if (!rp || rp.turn !== 'me' || rp.res) return;
  const card = rpCard();
  const r = spoken ? checkSpoken(card, text) : check(card, text);
  rp.said = text;
  rp.res = r === 'no' ? 'no' : 'ok';
  if (rp.res === 'ok') rp.right++;
  else rp.misses.push(rpLines()[rp.i].target);
  render();
  if (rp.res === 'no') say(rpLines()[rp.i].target);
}
function rpNext() { if (!rp || !rp.res) return; rp.i++; rpAdvance(); }
function rpRetry() {
  if (!rp || rp.res !== 'no') return;
  rp.misses.pop();
  Object.assign(rp, { res: null, said: '', err: '' });
  render();
}
async function rpRecStart(auto = false) {
  if (!rp || rp.turn !== 'me' || rp.res || rp.phase || starting) return;
  const tok = rp.tok;
  starting = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
    starting = false;
    if (auto && rpLive(tok)) { rp.err = 'Tap the mic to answer.'; render(); return; }
    micBlocked = true; if (rp) rp.typing = true; render(); return;
  }
  starting = false;
  if (!rpLive(tok) || rp.phase || rp.res) { stream.getTracks().forEach((t) => t.stop()); return; }
  stopAll();
  rp.auto = true; // the mic works: open it by itself on later turns
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/aac'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [];
  let r;
  try { r = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch {
    stream.getTracks().forEach((t) => t.stop()); micBlocked = true; rp.typing = true; render(); return;
  }
  rpRec = r;
  r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (r.vad) r.vad.stop();
    if (rpRec === r) rpRec = null;
    if (r.discard || !rpLive(tok)) return;
    if (r.vad && r.vad.ok && !r.vad.heard) { rp.phase = null; rp.err = 'Nothing was heard. Tap the mic and try again.'; render(); return; }
    rpTranscribe(new Blob(chunks, { type: r.mimeType || type || 'audio/mp4' }), tok);
  };
  r.start();
  Object.assign(rp, { phase: 'rec', err: '' });
  r.vad = listen(stream, { wait: 8000, pauseMs: 1100, alive: () => rpLive(tok) && rpRec === r, stopFn: () => rpStop() });
  render();
  rpTimer = setTimeout(() => rpStop(), 15000);
}
function rpStop(discard) {
  clearTimeout(rpTimer);
  if (rpRec && rpRec.state !== 'inactive') { if (discard) rpRec.discard = true; rpRec.stop(); }
  if (discard && rp && rp.phase === 'rec') rp.phase = null;
}
async function rpTranscribe(blob, tok) {
  rp.phase = 'busy';
  render();
  try {
    const r = await fetch(`/api/stt?lang=${encodeURIComponent(C.speechLanguage)}`, {
      method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-passcode': PASS }, body: blob,
    });
    if (!rpLive(tok)) return;
    if (r.status === 401) { PASS = ''; store.set(PASS_KEY, null); needPass = true; throw new Error('passcode'); }
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    rp.phase = null;
    if (!j.text) { rp.err = 'Nothing was heard. Tap the mic and try again.'; render(); return; }
    rpAnswer(j.text, true);
  } catch {
    if (!rpLive(tok)) return;
    rp.phase = null;
    rp.err = 'Could not check that recording. Try again, or type your line.';
    render();
  }
}
function rpQuit() { rpStop(true); stopAll(); rp = null; render(); window.scrollTo(0, 0); }
function vRoleplay() {
  const u = U[rp.u];
  const lines = rpLines();
  const mine = lines.filter((l) => l.speaker === rp.me).length;
  const other = rpSpeakers(rp.u).filter((s) => s !== rp.me).join(', ');
  if (rp.turn === 'done') {
    let h = `<section class="sheet"><p class="lbl">Role-play · Unit ${rp.u + 1}</p><h1>${rp.right} of ${mine} lines right</h1>`;
    h += rp.misses.length
      ? `<p class="muted">Lines to work on:</p><ul class="misses">${rp.misses.map((m) => `<li lang="${esc(C.lang)}">${esc(R(m))}</li>`).join('')}</ul>`
      : `<p class="muted">You held up your side of the whole conversation.</p>`;
    const swap = rpSpeakers(rp.u).find((s) => s !== rp.me);
    return h + `<div class="row"><button class="btn" data-act="rp-start" data-u="${rp.u}" data-s="${esc(rp.me)}" data-primary>Again</button>`
      + (swap ? `<button class="btn ghost" data-act="rp-start" data-u="${rp.u}" data-s="${esc(swap)}">Play ${esc(swap)} instead</button>` : '')
      + '<button class="btn link" data-act="rp-quit">Back to course</button></div></section>';
  }
  const done = lines.slice(0, rp.i).filter((l) => l.speaker === rp.me).length;
  let h = `<div class="bar"><i style="width:${Math.round((rp.i / lines.length) * 100)}%"></i></div>`
    + `<div class="meta"><span>Role-play · Unit ${rp.u + 1} · You are ${esc(rp.me)}</span><span>${done} / ${mine}</span></div><section class="sheet">`;
  // The conversation so far: what was said, in Spanish only.
  h += '<ol class="rp-log">';
  lines.slice(0, rp.i + 1).forEach((l, i) => {
    const me = l.speaker === rp.me;
    const current = i === rp.i;
    if (me && current && rp.res !== 'ok') return; // your line joins the conversation once you get it right
    h += `<li class="${me ? 'rp-me' : 'rp-them'}${current && !me ? ' rp-now' : ''}"><p class="who">${esc(l.speaker)}</p><p lang="${esc(C.lang)}">${esc(R(l.target))}</p></li>`;
  });
  h += '</ol>';
  if (rp.turn === 'them') {
    h += `<p class="muted center">${esc(other)} is speaking…</p>`;
  } else if (rp.turn === 'me' && !rp.res) {
    const l = lines[rp.i];
    h += `<p class="how">Your turn. Say ${esc(rp.me)}’s line.</p>`
      + (rp.hint ? `<p class="enq">${esc(l.en)}</p>` : '<div class="row" style="justify-content:center"><button class="btn link" data-act="rp-hint">Hint (English)</button></div>');
    if (rp.typing || !speechOn()) {
      const keys = C.keys || [];
      h += `<form id="rf" autocomplete="off"><input type="text" id="rans" aria-label="Your line" autocapitalize="off" autocorrect="off" spellcheck="false" lang="${esc(C.lang)}">`
        + (keys.length ? `<div class="keys">${keys.map((k) => `<button type="button" data-act="key" data-t="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : '')
        + `<div class="row"><button class="btn" type="submit">Check</button>${speechOn() ? '<button class="btn link" type="button" data-act="rp-speak">Speak instead</button>' : ''}</div></form>`;
    } else {
      h += micHtml(rp.phase, rp.err, 'Tap and speak', 'rp-mic');
      if (!rp.phase) h += '<div class="row" style="justify-content:center"><button class="btn link" data-act="rp-type">Type instead</button></div>';
    }
  } else if (rp.res) {
    const l = lines[rp.i];
    const ok = rp.res === 'ok';
    h += `<div class="answer"><p class="verdict ${ok ? 'v-ok' : 'v-no'}">${ok ? 'Right' : 'Not quite'}</p>`
      + (rp.said ? `<p class="muted small">You said: <span lang="${esc(C.lang)}">${esc(rp.said)}</span></p>` : '')
      + (ok ? '' : `<p class="muted small">${esc(rp.me)}’s line:</p><p class="l-es" lang="${esc(C.lang)}">${esc(R(l.target))}</p>`)
      + `<div class="row"><button class="btn ghost" data-act="say" data-t="${esc(l.target)}">${PLAY} Hear the line</button></div></div>`
      + `<div class="row">${ok ? '' : '<button class="btn ghost" data-act="rp-retry">Try again</button>'}<button class="btn wide" data-act="rp-next" data-primary>Next</button></div>`;
  }
  return h + '<div class="row" style="justify-content:center"><button class="btn link" data-act="rp-quit">End role-play</button></div></section>';
}

/* ---------- sounds: minimal-pair ear training ----------
   Pronunciation first, as in Fluent Forever: hear one word of a pair such as pero / perro and pick
   which it was. Listening only, so it costs no speech checking. Rounds sit outside the daily review
   queue. The last results for each contrast are kept in S.snd as a string of 1s and 0s. */
const ROUND = 10;
const SND_KEEP = 20;
let snd = null; // the round in progress
const SETS = () => (C && Array.isArray(C.sounds) ? C.sounds : []);
function sndScore(id) {
  const h = (S.snd && S.snd[id]) || '';
  const last = h.slice(-ROUND);
  return { tried: h.length, right: [...last].filter((x) => x === '1').length, of: last.length };
}
const sndMastered = (id) => { const s = sndScore(id); return s.of >= ROUND && s.right >= ROUND - 1; };
function sndStart(si) {
  const set = SETS()[si];
  if (!set) return;
  const trials = [];
  let prev = '';
  while (trials.length < ROUND) {
    const p = Math.floor(Math.random() * set.pairs.length);
    const side = Math.random() < 0.5 ? 'a' : 'b';
    if (p + side === prev && set.pairs.length > 1) continue; // never the same word twice in a row
    prev = p + side;
    trials.push({ p, side, swap: Math.random() < 0.5 });
  }
  snd = { si, trials, i: 0, pick: null, right: 0, misses: [] };
  render();
  sndPlay();
}
const sndTrial = () => snd.trials[snd.i];
const sndPair = (t = sndTrial()) => SETS()[snd.si].pairs[t.p];
function sndPlay() { const t = sndTrial(); say(sndPair(t)[t.side]); }
function sndAnswer(side) {
  if (!snd || snd.pick || snd.done) return;
  const t = sndTrial();
  const pr = sndPair(t);
  const ok = side === t.side;
  snd.pick = side;
  if (ok) snd.right++;
  else snd.misses.push(`${pr[t.side]} (heard) vs ${pr[side]}`);
  if (!S.snd) S.snd = {};
  const id = SETS()[snd.si].id;
  S.snd[id] = ((S.snd[id] || '') + (ok ? '1' : '0')).slice(-SND_KEEP);
  touchDay(); save();
  render();
  // Right: hear it once more. Wrong: hear the word that played, then the one you picked.
  if (ok) say(pr[t.side]);
  else sayAll([pr[t.side], pr[side]]);
}
function sndNext() {
  if (!snd) return;
  if (!snd.pick) return;
  snd.i++;
  snd.pick = null;
  if (snd.i >= snd.trials.length) { snd.done = true; stopAll(); render(); return; }
  render();
  sndPlay();
}
function vSounds() {
  const sets = SETS();
  if (snd && !snd.done) {
    const set = sets[snd.si];
    const t = sndTrial();
    const pr = sndPair(t);
    const order = t.swap ? ['b', 'a'] : ['a', 'b'];
    let h = `<div class="bar"><i style="width:${Math.round((snd.i / snd.trials.length) * 100)}%"></i></div>`
      + `<div class="meta"><span>Sounds · ${esc(set.title)}</span><span>${snd.i + 1} / ${snd.trials.length}</span></div><section class="sheet">`
      + `<p class="how">Which word did you hear?</p>`
      + `<div class="row" style="justify-content:center"><button class="btn ghost" data-act="snd-play">${PLAY} Play again</button></div>`
      + '<div class="pairs">';
    order.forEach((side, k) => {
      const cls = !snd.pick ? '' : side === t.side ? ' p-ok' : side === snd.pick ? ' p-no' : ' p-dim';
      h += `<button class="pairbtn${cls}" data-act="snd-pick" data-side="${side}"${snd.pick ? ' disabled' : ''}>`
        + `<span class="pw" lang="${esc(C.lang)}">${esc(pr[side])}</span>`
        + `${snd.pick ? `<span class="pe">${esc(pr[side + 'En'] || '')}</span>` : ''}<small>${k + 1}</small></button>`;
    });
    h += '</div>';
    if (snd.pick) {
      const ok = snd.pick === t.side;
      h += `<div class="answer"><p class="verdict ${ok ? 'v-ok' : 'v-no'}">${ok ? 'Right' : `That was ${esc(pr[t.side])}`}</p>`
        + `<p class="muted small">Tap a word to hear it again.</p>`
        + `<div class="row"><button class="btn ghost" data-act="say" data-t="${esc(pr.a)}">${PLAY} ${esc(pr.a)}</button><button class="btn ghost" data-act="say" data-t="${esc(pr.b)}">${PLAY} ${esc(pr.b)}</button></div></div>`
        + '<div class="row"><button class="btn wide" data-act="snd-next" data-primary>Next</button></div>';
    }
    h += '<div class="row" style="justify-content:center"><button class="btn link" data-act="snd-quit">End round</button></div></section>';
    return h;
  }
  if (snd && snd.done) {
    const set = sets[snd.si];
    let h = `<section class="sheet"><p class="lbl">${esc(set.title)}</p><h1>${snd.right} of ${snd.trials.length} right</h1>`;
    h += snd.misses.length
      ? `<p class="muted">Mixed up:</p><ul class="misses">${snd.misses.map((m) => `<li lang="${esc(C.lang)}">${esc(m)}</li>`).join('')}</ul>`
      : '<p class="muted">A clean round.</p>';
    if (sndMastered(set.id)) h += '<p class="muted small">Your ear has this contrast. Come back to it now and then, or move on.</p>';
    return h + `<div class="row"><button class="btn" data-act="snd-start" data-s="${snd.si}" data-primary>Another round</button><button class="btn ghost" data-act="snd-quit">All sounds</button></div></section>`;
  }
  let h = '<section class="sheet"><p class="lbl">Sounds</p><h1>Train your ear first</h1>'
    + `<p class="muted">Each round plays ${ROUND} words. Pick which one you heard. A contrast counts as learned at ${ROUND - 1} of the last ${ROUND} right. Listening only, so it takes about two minutes and never uses speech checking.</p>`;
  // Next up: the first contrast not yet learned, in course order (or the first one if all are learned).
  const nx = Math.max(0, sets.findIndex((set) => !sndMastered(set.id)));
  const allDone = sets.every((set) => sndMastered(set.id));
  h += `<div class="row"><button class="btn wide" data-act="snd-start" data-s="${nx}" data-primary>${allDone ? 'Review' : 'Practice'} ${esc(sets[nx].title)}</button></div></section>`;
  sets.forEach((set, si) => {
    const s = sndScore(set.id);
    const status = s.tried === 0 ? 'Not started' : sndMastered(set.id) ? 'Learned' : `${s.right} of last ${s.of} right`;
    h += `<details><summary><span>${esc(set.title)} <span class="muted" style="font-weight:400">${esc(set.en || '')}</span></span><small>${status}</small></summary><div class="dbody">`
      + (set.note ? `<p class="note">${noteHtml(set.note)}</p>` : '')
      + '<div class="pairlist">'
      + set.pairs.map((pr) => `<div class="pairrow">${['a', 'b'].map((x) => `<button class="pairplay" data-act="say" data-t="${esc(pr[x])}">${PLAY}<span><b lang="${esc(C.lang)}">${esc(pr[x])}</b><small>${esc(pr[x + 'En'] || '')}</small></span></button>`).join('')}</div>`).join('')
      + `</div><div class="row"><button class="btn" data-act="snd-start" data-s="${si}">Practice ${esc(set.title)}</button></div></div></details>`;
  });
  return h;
}

/* ---------- events ---------- */
document.addEventListener('click', async (e) => {
  const tb = e.target.closest('[data-tab]');
  if (tb) { tab = tb.dataset.tab; confirmReset = false; copied = false; if (sess && tab !== 'today') { stopRec(true); stopAll(); } if (talk && tab !== 'talk') { stopTalkRec(true); stopAll(); } if (snd && tab !== 'sounds') { stopAll(); snd = null; } if (rp && tab !== 'course') { rpStop(true); stopAll(); rp = null; } render(); window.scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act;
  if (a === 'pick') openCourse(b.dataset.id);
  else if (a === 'start') { unlockAudio(); start(allowance()); }
  else if (a === 'more') { unlockAudio(); start(5); }
  else if (a === 'say') {
    // Replaying the prompt restarts the speed clock (and hands-free listening) once it ends.
    const waiting = sess && !sess.end && tab === 'today' && !sess.shown && !sess.phase;
    say(b.dataset.t, waiting ? afterPrompt(sess.tok) : null);
  }
  else if (a === 'pause') togglePause();
  else if (a === 'snd-start') { unlockAudio(); sndStart(+b.dataset.s); }
  else if (a === 'rp-start') { unlockAudio(); rpStart(+b.dataset.u, b.dataset.s); }
  else if (a === 'rp-mic') { if (rp && rp.phase === 'rec') rpStop(); else rpRecStart(); }
  else if (a === 'rp-hint') { if (rp) { rp.hint = true; render(); } }
  else if (a === 'rp-type') { if (rp) { rp.typing = true; render(); const i = $('#rans'); if (i) i.focus(); } }
  else if (a === 'rp-speak') { if (rp) { rp.typing = false; render(); } }
  else if (a === 'rp-next') rpNext();
  else if (a === 'rp-retry') rpRetry();
  else if (a === 'rp-quit') rpQuit();
  else if (a === 'snd-play') sndPlay();
  else if (a === 'snd-pick') sndAnswer(b.dataset.side);
  else if (a === 'snd-next') sndNext();
  else if (a === 'snd-quit') { stopAll(); snd = null; render(); window.scrollTo(0, 0); }
  else if (a === 'talk-start') startTalk(+b.dataset.u);
  else if (a === 'talk-mic') { unlockAudio(); if (talk.phase === 'rec') stopTalkRec(); else if (!talk.phase) startTalkRec(); }
  else if (a === 'talk-en') { const m = talk.msgs[+b.dataset.i]; m.showEn = !m.showEn; render(); }
  else if (a === 'talk-type') { stopTalkRec(true); talk.typing = !talk.typing; talk.micErr = ''; render(); }
  else if (a === 'talk-retry') talkTurn();
  else if (a === 'talk-finish') { stopAll(); if (talk.msgs.some((m) => m.role === 'me')) endTalk(); else talk = null; render(); }
  else if (a === 'talk-close') { stopAll(); talk = null; render(); }
  else if (a === 'dlg') sayAll(U[+b.dataset.u].dialogue.map((l) => l.target));
  else if (a === 'learned') learned();
  else if (a === 'mic') { unlockAudio(); if (sess.phase === 'rec' && sess.count > 0) goNow(); else if (sess.phase === 'rec') { if (rec) rec.manual = true; stopRec(); } else if (!sess.phase) startRec(); }
  else if (a === 'reveal') { sess.shown = true; sess.res = S.mode === 'type' ? 'no' : null; sess.typed = ''; render(); auto(); }
  else if (a === 'grade') grade(b.dataset.g);
  else if (a === 'quit' || a === 'home') { stopRec(true); stopAll(); sess = null; render(); }
  else if (a === 'set') {
    const k = b.dataset.k; const v = b.dataset.v;
    if (k === 'mode') S.mode = v;
    else if (k === 'hands') { S.hands = v === 'true'; unlockAudio(); }
    else if (k === 'slow') S.slow = v === 'true';
    else if (k === 'showRom') S.showRom = v === 'true';
    else if (k === 'perDay') S.perDay = +v;
    else if (k === 'variant') S.variant = v;
    save(); render();
  }
  else if (a === 'copyprompt') {
    try {
      const txt = await fetch('/course-prompt.txt').then((r) => r.text());
      await navigator.clipboard.writeText(txt);
      copied = true; render();
    } catch { window.open('/course-prompt.txt', '_blank'); }
  }
  else if (a === 'key') {
    const i = $('#ans') || $('#tans');
    if (i) {
      const s = i.selectionStart ?? i.value.length;
      const x = i.selectionEnd ?? s;
      i.value = i.value.slice(0, s) + b.dataset.t + i.value.slice(x);
      i.focus();
      i.setSelectionRange(s + b.dataset.t.length, s + b.dataset.t.length);
    }
  }
  else if (a === 'askreset') { confirmReset = true; render(); }
  else if (a === 'noreset') { confirmReset = false; render(); }
  else if (a === 'reset') { S = clean({ mode: S.mode, slow: S.slow, hands: S.hands, hv: 2, perDay: S.perDay, showRom: S.showRom, variant: S.variant }); sess = null; confirmReset = false; save(); render(); }
});
// Leaving the app mid-session (phone call, switching apps): stop listening and pause hands-free.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  if (talk) { stopTalkRec(true); stopAll(); render(); }
  if (!sess || sess.end) return;
  stopRec(true);
  stopAll();
  stopNext();
  if (S.hands) sess.paused = true;
  render();
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'langsel' && e.target.value) openCourse(e.target.value);
  if (e.target.id === 'tunit') { talkUnit = +e.target.value; render(); }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'pf') { const v = ($('#pass').value || '').trim(); if (v) savePasscode(v); return; }
  if (e.target.id === 'tf') { const v = ($('#tans').value || '').trim(); if (v && talk) addMine(v); return; }
  if (e.target.id === 'rf') { const v = ($('#rans').value || '').trim(); if (v && rp) rpAnswer(v, false); return; }
  if (!sess || sess.end) return;
  const i = $('#ans');
  if (!i || !i.value.trim()) return;
  sess.typed = i.value.trim();
  sess.heard = null;
  sess.res = check(BY[cur().id], sess.typed);
  sess.shown = true;
  render();
  auto();
});
document.addEventListener('keydown', (e) => {
  if (tab === 'course' && rp && rp.res && (e.key === 'Enter' || e.key === ' ') && e.target.tagName !== 'INPUT') { e.preventDefault(); rpNext(); return; }
  if (tab === 'sounds' && snd && !snd.done) {
    const btns = [...document.querySelectorAll('[data-act="snd-pick"]')];
    if (!snd.pick && (e.key === '1' || e.key === '2')) { e.preventDefault(); const bt = btns[+e.key - 1]; if (bt) sndAnswer(bt.dataset.side); }
    else if (snd.pick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sndNext(); }
    else if (e.key === 'r') { e.preventDefault(); sndPlay(); }
    return;
  }
  if (!sess || sess.end || tab !== 'today' || !sess.shown || sess.res || cur().phase === 'learn') return;
  const g = { 1: 'miss', 2: 'slow', 3: 'good' }[e.key];
  if (g) { e.preventDefault(); grade(g); }
});

/* ---------- boot ---------- */
(async function boot() {
  try {
    const idx = await fetch('/courses/index.json', { cache: 'no-cache' }).then((r) => r.json());
    INDEX = idx.courses || [];
  } catch {
    $('#view').innerHTML = '<section class="sheet"><p class="err">The app could not load. Check your connection and reload.</p></section>';
    return;
  }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = pickVoice;
  // Ask the server whether speech checking needs a passcode (only if APP_PASSCODE is set in Vercel).
  fetch('/api/stt', { headers: PASS ? { 'x-passcode': PASS } : {} })
    .then((r) => { if (r.status === 401) { needPass = true; if (PASS) { PASS = ''; store.set(PASS_KEY, null); } render(); } })
    .catch(() => {});
  checkChat();
  const hash = (location.hash || '').replace('#', '');
  let id = INDEX.some((c) => c.id === hash) ? hash : store.get(COURSE_KEY);
  if (!id && store.get(stateKey('es'))) id = 'es'; // people who used the Spanish-only version
  if (id && INDEX.some((c) => c.id === id)) await openCourse(id);
  else { tab = 'pick'; render(); }
})();
