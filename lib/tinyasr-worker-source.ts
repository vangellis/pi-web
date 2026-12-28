/** Single-thread tinyasr WebAssembly worker source, adapted from tinyasr's web demo. */
export const TINYASR_WORKER_SOURCE = String.raw`
let x = null, MEM = null;
const models = {};
const BEAM = 1;
let S = 0, M = 0, vadBytes = null, paraBytes = null;
function mem() { return new Uint8Array(MEM.buffer); }
function str(p) {
  if (!p) return null;
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}
function put(b) {
  const p = x.tinyasr_alloc(b.length);
  mem().set(b, p);
  return [p, b.length];
}
function cstr(s) { return put(new TextEncoder().encode(s + "\0")); }
function free(a) { x.tinyasr_dealloc(a[0], a[1]); }
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(MEM.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
}
function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf)), v = put(vadBytes), err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a); free(v);
  const e = str(err);
  x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || "could not load " + file);
  if (paraBytes) {
    const pb = put(paraBytes), pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
    free(pb);
    x.tinyasr_dealloc(pe, 256);
  }
  models[file] = m;
}
function create(make, lang) {
  const l = cstr(lang || ""), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const p = make(l[0], err, 512), e = str(err);
  free(l);
  x.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(e || "could not start recognition");
  return p;
}
function newSession(lang) {
  return create((l, err, n) => x.tinyasr_session_new(M, l, x.tinyasr_clock(), BEAM, 0, err, n), lang);
}
function stop() {
  if (!S) return;
  postMessage({ type: "events", ev: JSON.parse(str(x.tinyasr_session_finish(S))) });
  x.tinyasr_session_free(S);
  S = 0;
}
onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      x = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now: () => performance.now() / 1000 } }).exports;
      MEM = x.memory;
      vadBytes = new Uint8Array(m.vad);
      paraBytes = m.para ? new Uint8Array(m.para) : null;
      postMessage({ type: "ready" });
    } else if (m.type === "model") {
      const t = performance.now();
      load(m.file, m.buf);
      postMessage({ type: "loaded", file: m.file, ms: performance.now() - t });
    } else if (m.type === "start") {
      stop();
      M = models[m.file];
      if (!M) throw new Error("model not loaded: " + m.file);
      S = newSession(m.lang);
      postMessage({ type: "started" });
    } else if (m.type === "audio") {
      if (S) postMessage({ type: "events", ev: JSON.parse(str(withPcm(m.x, p => x.tinyasr_session_push(S, p, m.x.length)))) });
    } else if (m.type === "stop") {
      stop();
      postMessage({ type: "stopped" });
    } else if (m.type === "cancel") {
      if (S) {
        x.tinyasr_session_free(S);
        S = 0;
      }
    }
  } catch (err) {
    postMessage({ type: "error", text: String(err && err.stack || err) });
  }
};
`;
