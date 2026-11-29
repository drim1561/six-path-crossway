// chat-models.js: Maple Chat's model files on this PC. Downloads them from the R2 bucket by data/chat-models.json, keeps
// them in the page's own private storage (OPFS, folder chat-models/), checks each by size and SHA-256, and removes them.
// Maple Chat in the overlay, task 3 (docs/superpowers/specs/2026-11-29-maple-chat-overlay-design.md).
// - Packs: read (the chat reader), translate (Korean to English), replies (English to Korean). A file belongs to one pack.
// - A download goes to <name>.part. A cut download resumes from where it stopped with a Range request (a server that answers
//   the whole file instead starts over). A whole file is hashed; a wrong one is thrown away. Then it's renamed into place
//   and its hash noted in checked.json, so a later start only compares sizes.
// - The browser may clear OPFS (storage.persisted() is false in the app), so status() at start tells what's missing.
// - Nothing here reads chat. Tests: tests/chat-models.test.js (npm run test:chat-models).
(function () {
  const DIR = 'chat-models', NOTE = 'checked.json', TRIES = 4;
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

  // list: the parsed chat-models.json. opts.fetch and opts.root swap the network and the storage (tests).
  function create(list, opts = {}) {
    const get = opts.fetch || ((...a) => fetch(...a));
    const url = f => list.base.replace(/\/+$/, '') + '/' + list.version + '/' + f.name;
    const files = packs => list.files.filter(f => !packs || [].concat(packs).includes(f.pack));
    const root = () => opts.root || navigator.storage.getDirectory();
    const dir = async create => (await root()).getDirectoryHandle(DIR, { create });   // made only when something is written
    const handle = async (name, create) => { try { return await (await dir(create)).getFileHandle(name, { create }); } catch { return null; } };
    const sizeOf = async name => { const h = await handle(name); return h ? (await h.getFile()).size : -1; };
    const drop = async name => { try { await (await dir()).removeEntry(name); } catch { /* not there */ } };

    async function readNote() { try { const h = await handle(NOTE); return h ? JSON.parse(await (await h.getFile()).text()) : {}; } catch { return {}; } }
    let noteQ = Promise.resolve();
    function editNote(fn) {
      return (noteQ = noteQ.then(async () => { const n = await readNote(); fn(n); const w = await (await handle(NOTE, true)).createWritable(); await w.write(JSON.stringify(n)); await w.close(); }));
    }

    // { packs: { read: { have, size, got } }, files: [{ name, pack, size, have }], have, size, got }  (got: bytes on the PC, parts too)
    async function status() {
      const note = await readNote(), res = { packs: {}, files: [], size: 0, got: 0 };
      for (const f of list.files) {
        const s = await sizeOf(f.name), have = s === f.size && note[f.name] === f.sha256;
        const got = have ? f.size : Math.max(0, await sizeOf(f.name + '.part'));
        const p = res.packs[f.pack] || (res.packs[f.pack] = { have: true, size: 0, got: 0 });
        p.have = p.have && have; p.size += f.size; p.got += got; res.size += f.size; res.got += got;
        res.files.push({ name: f.name, pack: f.pack, size: f.size, have });
      }
      res.have = Object.values(res.packs).every(p => p.have);
      return res;
    }

    // one file into <name>.part, resuming; then hash, rename, note. onBytes(n) after each piece.
    async function one(f, signal, onBytes) {
      const part = f.name + '.part';
      for (let attempt = 1; ; attempt++) {
        let at = Math.max(0, await sizeOf(part));
        if (at > f.size) { await drop(part); at = 0; }
        try {
          if (at < f.size) {
            const r = await get(url(f), { signal, cache: 'no-store', headers: at ? { Range: 'bytes=' + at + '-' } : {} });
            if (!r.ok) throw new Error('chat-models: ' + f.name + ' ' + r.status);
            if (at && r.status !== 206) { at = 0; onBytes(-(await sizeOf(part))); }   // the whole file came back, start over
            const w = await (await handle(part, true)).createWritable({ keepExistingData: at > 0 });
            if (at) await w.seek(at); else await w.truncate(0);
            try {
              const rd = r.body.getReader();
              for (;;) { const { done, value } = await rd.read(); if (done) break; await w.write(value); at += value.length; onBytes(value.length); }
            } finally { await w.close(); }
            if (at < f.size) throw new Error('chat-models: ' + f.name + ' stopped at ' + at + ' of ' + f.size);
          }
          const h = await handle(part), file = await h.getFile();
          if (file.size !== f.size || hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())) !== f.sha256) {
            await drop(part); onBytes(-file.size);
            throw Object.assign(new Error('chat-models: ' + f.name + ' came down wrong'), { wrong: true });
          }
          await drop(f.name);
          if (h.move) await h.move(f.name);
          else { const w = await (await handle(f.name, true)).createWritable(); await w.write(file); await w.close(); await drop(part); }
          await editNote(n => { n[f.name] = f.sha256; });
          return;
        } catch (e) {
          if (signal && signal.aborted) throw e;
          if (attempt >= TRIES) throw e;
          await new Promise(r => setTimeout(r, opts.wait ?? 500 * attempt));
        }
      }
    }

    // download what packs need. onProgress({ got, size, file }) as bytes arrive. Stops with signal (an AbortController's).
    async function download(packs, { onProgress, signal } = {}) {
      const st = await status(), want = files(packs), need = want.filter(f => !st.files.find(s => s.name === f.name).have);
      const size = want.reduce((a, f) => a + f.size, 0);
      let got = 0;
      for (const f of want) got += need.includes(f) ? Math.max(0, await sizeOf(f.name + '.part')) : f.size;
      const tell = file => onProgress && onProgress({ got, size, file });
      tell(null);
      for (const f of need) await one(f, signal, n => { got += n; tell(f.name); });
      try { await navigator.storage.persist?.(); } catch { /* best effort */ }
      tell(null);
      return status();
    }

    // the file as a File (a Blob), only when it's whole and checked
    async function file(name) {
      const f = list.files.find(x => x.name === name); if (!f) throw new Error('chat-models: no file ' + name);
      const h = await handle(name), note = await readNote(), b = h && await h.getFile();
      if (!b || b.size !== f.size || note[name] !== f.sha256) throw new Error('chat-models: ' + name + ' is not on this PC');
      return b;
    }

    // every file of packs (all when none), parts too. Removing everything removes the folder.
    async function remove(packs) {
      for (const f of files(packs)) { await drop(f.name); await drop(f.name + '.part'); }
      await editNote(n => { for (const f of files(packs)) delete n[f.name]; });
      if (!packs) { try { await (await root()).removeEntry(DIR, { recursive: true }); } catch { /* gone */ } }
      return status();
    }

    return {
      list, status, download, file, remove,
      bytes: async name => (await file(name)).arrayBuffer(),
      url: async name => URL.createObjectURL(await file(name)),
      size: packs => files(packs).reduce((a, f) => a + f.size, 0),
    };
  }

  window.ChatModels = { create };
})();
