// chat-ocr.js: reads one row of the game's chat box with the PP-OCRv5 Korean reading model (Apache 2.0) on
// onnxruntime-web (MIT), in the page, one thread. Maple Chat in the overlay (docs/superpowers/specs/2026-11-29-maple-chat-overlay-design.md).
// A row goes in as a box of any picture the canvas can draw (a frame, a bitmap): stretched to 48 px high with smoothing,
// colours as BGR in -1..1, and the model's letters come out by plain CTC (best letter per step, repeats and blanks dropped).
// The dictionary is the model's own, from its metadata ('character'), with the blank first and a space last.
// Accuracy on the known rows is pinned in tests/chat-ocr.test.js (npm run test:chat-ocr).
(function () {
  const H = 48;
  const HANGUL = /[가-힣ㄱ-ㆎ]/;

  // RGBA pixels (H rows of w) to the model's input: three planes B, G, R, each (v / 255 - 0.5) / 0.5
  function toInput(px, w, h) {
    const n = w * h, a = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      a[i] = px[i * 4 + 2] / 127.5 - 1; a[n + i] = px[i * 4 + 1] / 127.5 - 1; a[2 * n + i] = px[i * 4] / 127.5 - 1;
    }
    return a;
  }

  // data is T steps of C scores. Returns the text and how sure the model was: the lowest and the mean score of the letters it kept.
  function decode(data, T, C, chars) {
    let text = '', last = 0, sum = 0, n = 0, min = 1;
    for (let t = 0; t < T; t++) {
      let bi = 0, bv = -Infinity;
      for (let k = 0; k < C; k++) { const v = data[t * C + k]; if (v > bv) { bv = v; bi = k; } }
      if (bi !== 0 && bi !== last) { text += chars[bi] ?? ''; sum += bv; n++; if (bv < min) min = bv; }
      last = bi;
    }
    return { text, conf: n ? sum / n : 0, min: n ? min : 0 };
  }

  // ort: the onnxruntime-web global. model: the .onnx bytes. dict: the model's letters (from its metadata).
  async function open(ort, model, dict) {
    const session = await ort.InferenceSession.create(model instanceof Uint8Array ? model : new Uint8Array(model), { executionProviders: ['wasm'] });
    const chars = ['', ...dict, ' '];
    const input = session.inputNames[0], output = session.outputNames[0];
    let canvas = null;
    // read the box sx, sy, sw, sh of src (anything drawImage takes)
    async function read(src, sx, sy, sw, sh) {
      const w = Math.max(8, Math.ceil(H * sw / sh));
      if (!canvas || canvas.width < w) canvas = new OffscreenCanvas(Math.max(w, 512), H);
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.clearRect(0, 0, canvas.width, H); g.drawImage(src, sx, sy, sw, sh, 0, 0, w, H);
      const px = g.getImageData(0, 0, w, H).data;
      const out = (await session.run({ [input]: new ort.Tensor('float32', toInput(px, w, H), [1, 3, H, w]) }))[output];
      if (out.dims[2] !== chars.length) throw new Error('chat-ocr: the dictionary has ' + chars.length + ' letters and the model ' + out.dims[2]);
      return decode(out.data, out.dims[1], out.dims[2], chars);
    }
    return { read, release: () => session.release() };
  }

  window.ChatOcr = { H, toInput, decode, open, hasKorean: s => HANGUL.test(String(s || '')) };
})();
