// chat-translate.js: Maple Chat in the overlay, the part that turns Korean lines into English and typed English into Korean
// (docs/superpowers/specs/2026-11-29-maple-chat-overlay-design.md, task 5).
// Slang and Translate are lifted from chat-translator/index.html word for word (tests/chat-translate.test.js checks they
// stay the same), with its rules in data/slang.json (a copy of chat-translator/slang.json, checked the same way).
// The translator under them is Firefox's Bergamot engine in a worker, with the ko-en and en-ko models, all from
// chat-models.js. Bergamot's translator-worker.js finds its wasm and glue script by paths next to itself, which don't
// work from a blob URL, so its two lookups are patched to take the bytes handed over at initialize. Its translator.js is
// not used: the few lines it would give (a worker message bridge) are here, without its model registry download.
// Slang, Translate and patchWorker run in Node too; openEngine needs a page.
(function (root) {
  'use strict';

/* ===== Slang */
// Game slang in and out of the on-device translator, which never learned 파퀘 or brb. Rules live in slang.json.
var Slang = (function () {
  'use strict';
  var EDGE = '[\\s.,!?~]';
  // Korean particles stick to the word before them (파퀘를, 커닝에서), so they count as a word end.
  var KO_END = '(?=$|' + EDGE + '|[을를이가은는도로랑만에의])';
  function tokenRe(r, korean) {
    // "whole" rules only count when they are the entire message (해해해 alone is ㅋㅋㅋ misread; 해해 볼게 is not).
    if (r.whole) return new RegExp('^()\\s*(' + r.match + ')[\\s.,!?~]*$', korean ? 'g' : 'gi');
    // "part" rules fix spellings inside a word (젠이안댐, 됬어), so the rule itself must be specific enough.
    if (r.part) return new RegExp('()(' + r.match + ')', 'g');
    // "end" rules (OCR misreads of ㅋㅋ like 국국) may be glued on, but only at the very end of the message.
    if (r.end) return new RegExp('()(' + r.match + ')(?=[\\s.,!?~]*$)', 'g');
    // Pure jamo (ㅋㅋ, ㅠㅠ, ㄱㄱ) never occur inside real words, and Korean types them glued on (갈게ㅋㅋ).
    if (korean && !/[가-힣]/.test(r.match)) return new RegExp('()(' + r.match + ')', 'g');
    return new RegExp('(^|' + EDGE + ')(' + r.match + ')' + (korean ? KO_END : '(?=$|' + EDGE + ')'), 'gi');
  }
  function tidy(s) { return s.replace(/\s+/g, ' ').replace(/\s+([?!.,~])/g, '$1').trim(); }
  function apply(text, rules, korean, swapKey, tailKey) {
    var tail = [], notes = [];
    (rules || []).forEach(function (r) {
      text = text.replace(tokenRe(r, korean), function (all, pre) {
        if (r.note && notes.indexOf(r.note) < 0) notes.push(r.note);
        if (r[tailKey] != null) { if (tail.indexOf(r[tailKey]) < 0) tail.push(r[tailKey]); return pre; }
        return pre + r[swapKey];
      });
    });
    return { text: tidy(text), tail: tail, notes: notes };
  }
  // The notes of the rules that matched, in the order the swaps ran (커닝 파퀘 is one rule, not three).
  function notes(text, rules, korean) { return apply(String(text || ''), korean ? rules.koIn : rules.enIn, korean, korean ? 'ko' : 'en', korean ? 'en' : 'ko').notes; }
  function incoming(ko, rules) { var a = apply(String(ko || ''), rules.koIn, true, 'ko', 'en'); return { ko: a.text, tail: a.tail }; }
  function outgoing(en, rules) { var a = apply(String(en || ''), rules.enIn, false, 'en', 'ko'); return { en: a.text, tail: a.tail }; }
  function fixEn(en, rules) {
    (rules.enFix || []).forEach(function (r) { en = en.replace(new RegExp('\\b(' + r.match + ')\\b', 'gi'), r.en); });
    return en;
  }
  function fixKo(ko, rules, tone) {
    (rules.koFix || []).forEach(function (r) { if (!r.tone || r.tone === tone) ko = ko.replace(new RegExp(r.match, 'g'), r.ko); });
    return ko;
  }
  return { incoming: incoming, outgoing: outgoing, notes: notes, fixEn: fixEn, fixKo: fixKo };
})();

/* ===== Translate */
// koEn and enKo are Edge Translator instances (or test stubs) with translate(text) -> Promise<string>.
var Translate = (function () {
  'use strict';
  function hasWords(s) { return /[^\s.,!?~]/.test(s); }
  function join(main, tail) { return [main].concat(tail).filter(Boolean).join(' ').trim(); }
  function toEnglish(ko, deps) {
    var inc = Slang.incoming(ko, deps.rules);
    var core = hasWords(inc.ko) ? deps.koEn.translate(inc.ko) : Promise.resolve('');
    return core.then(function (en) { return join(Slang.fixEn(en, deps.rules), inc.tail); });
  }
  function toKorean(en, deps) {
    var out = Slang.outgoing(en, deps.rules);
    var core = hasWords(out.en) ? deps.enKo.translate(out.en) : Promise.resolve('');
    return core.then(function (ko) { return join(Slang.fixKo(ko, deps.rules, deps.tone || 'casual'), out.tail); });
  }
  return { toEnglish: toEnglish, toKorean: toKorean };
})();

  /* ===== Bergamot engine */
  // The models per direction, by their names in data/chat-models.json. ko-en shares one vocab both ways.
  const PAIRS = {
    'ko-en': { model: 'model.koen.bin', lex: 'lex.koen.bin', vocabs: ['vocab.koen.spm'] },
    'en-ko': { model: 'model.enko.bin', lex: 'lex.enko.bin', vocabs: ['srcvocab.enko.spm', 'trgvocab.enko.spm'] },
  };
  const ENGINE = ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm'];
  // Each patch must find its text exactly once, so a changed worker file stops here instead of failing somewhere inside.
  const WORKER_PATCHES = [
    ["self.fetch(new URL('./bergamot-translator-worker.wasm', self.location))", "new Response(this.options.wasmBytes, { headers: { 'Content-Type': 'application/wasm' } })"],
    ["self.importScripts('bergamot-translator-worker.js')", 'self.importScripts(this.options.glueUrl)'],
  ];
  function patchWorker(src) {
    for (const [from, to] of WORKER_PATCHES) {
      if (src.split(from).length !== 2) throw new Error('chat-translate: translator-worker.js changed, ' + from + ' is not in it once');
      src = src.replace(from, () => to);
    }
    return src;
  }

  // bytes(name) gives a file as an ArrayBuffer (chat-models.js bytes). Resolves once the engine runs, with no model loaded:
  // a direction's model loads on its first line, so en-ko (the replies pack) is only needed once a reply is typed.
  async function openEngine({ bytes, cacheSize = 0 }) {
    const [worker0, glue, wasm] = await Promise.all(ENGINE.map(n => bytes(n)));
    const urls = [
      URL.createObjectURL(new Blob([patchWorker(new TextDecoder().decode(worker0))], { type: 'text/javascript' })),
      URL.createObjectURL(new Blob([glue], { type: 'text/javascript' })),
    ];
    const worker = new Worker(urls[0]), pending = new Map(), loads = new Map();
    let serial = 0, dead = null;
    const call = (name, args, transfer) => dead ? Promise.reject(dead) : new Promise((accept, reject) => {
      const id = ++serial; pending.set(id, { accept, reject, name });
      worker.postMessage({ id, name, args }, transfer || []);
    });
    const fail = err => { if (!dead) dead = err; for (const p of pending.values()) p.reject(dead); pending.clear(); };
    worker.addEventListener('message', ({ data: { id, result, error } }) => {
      const p = pending.get(id); if (!p) return; pending.delete(id);
      if (error !== undefined) p.reject(new Error('chat-translate: ' + p.name + ' failed, ' + (error && error.message)));
      else p.accept(result);
    });
    worker.addEventListener('error', e => { if (e.preventDefault) e.preventDefault(); fail(new Error('chat-translate: the translator stopped, ' + (e.message || 'worker error'))); });
    function close() {
      fail(new Error('chat-translate: closed')); worker.terminate();
      urls.forEach(u => URL.revokeObjectURL(u));
    }
    try { await call('initialize', [{ cacheSize, useNativeIntGemm: false, wasmBytes: wasm, glueUrl: urls[1] }], [wasm]); }
    catch (e) { close(); throw e; }

    function load(from, to) {
      const key = from + '-' + to, p = PAIRS[key];
      if (!p) return Promise.reject(new Error('chat-translate: no model for ' + key));
      if (!loads.has(key)) {
        const job = (async () => {
          const [model, shortlist, ...vocabs] = await Promise.all([p.model, p.lex, ...p.vocabs].map(n => bytes(n)));
          await call('loadTranslationModel', [{ from, to }, { model, shortlist, vocabs, config: {} }], [model, shortlist, ...vocabs]);
        })();
        job.catch(() => loads.delete(key)); // a failed load (files not downloaded yet) can be tried again
        loads.set(key, job);
      }
      return loads.get(key);
    }
    async function translate(from, to, text) {
      await load(from, to);
      const r = await call('translate', [{ models: [{ from, to }], texts: [{ text: String(text), html: false, qualityScores: false }] }]);
      return r[0].target.text;
    }
    // pair('ko', 'en') is the { translate(text) } Translate takes as koEn
    return { load, translate, pair: (from, to) => ({ translate: text => translate(from, to, text) }), close };
  }

  // The whole thing for the strip: create({ engine, rules }).toEnglish(ko) and .toKorean(en).
  function create({ engine, rules, tone }) {
    const koEn = engine.pair('ko', 'en'), enKo = engine.pair('en', 'ko');
    return {
      toEnglish: ko => Translate.toEnglish(ko, { rules, koEn }),
      toKorean: en => Translate.toKorean(en, { rules, enKo, tone: tone || 'casual' }),
    };
  }

  const api = { Slang, Translate, PAIRS, patchWorker, openEngine, create };
  root.ChatTranslate = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
