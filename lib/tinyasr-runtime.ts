import {
  normalizeTinyAsrBaseUrl,
  tinyAsrAssetUrls,
  type TinyAsrAssetUrls,
  type TinyAsrEvent,
} from "./tinyasr";
import { TINYASR_WORKER_SOURCE } from "./tinyasr-worker-source";

export interface TinyAsrRuntimeState {
  base: string | null;
  loaded: string[];
  loading: string[];
}

export interface TinyAsrWorkerSink {
  onEvents: (events: TinyAsrEvent[]) => void;
  onStopped: () => void;
  onError: (error: Error) => void;
}

interface PendingWaiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

function abortError(): Error {
  const error = new Error("Dictation cancelled");
  error.name = "AbortError";
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function waitWithSignal(promise: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener("abort", onAbort);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function fetchWasm(urls: string[], signal?: AbortSignal): Promise<ArrayBuffer> {
  let lastError: unknown = null;
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) {
        lastError = new Error(`HTTP ${response.status} for ${url}`);
        continue;
      }
      const buffer = await response.arrayBuffer();
      if (WebAssembly.validate(buffer)) return buffer;
      lastError = new Error(`Invalid WebAssembly at ${url}`);
    } catch (error) {
      if (isAbortError(error)) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not load tinyasr WebAssembly");
}

async function fetchGzip(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const buffer = await response.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head.length < 2 || head[0] !== 0x1f || head[1] !== 0x8b) return buffer;
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decompress tinyasr model files");
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

let worker: Worker | null = null;
let workerBase: string | null = null;
let targetBase: string | null = null;
let workerPromise: Promise<void> | null = null;
let generation = 0;
let pendingInit: PendingWaiter | null = null;
const pendingModels = new Map<string, PendingWaiter>();
const loadedModels = new Set<string>();
const loadingModels = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let sink: TinyAsrWorkerSink | null = null;

function publish(): void {
  for (const listener of listeners) listener();
}

export function subscribeTinyAsrRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTinyAsrRuntimeState(): TinyAsrRuntimeState {
  return {
    base: workerBase ?? targetBase,
    loaded: [...loadedModels],
    loading: [...loadingModels.keys()],
  };
}

export function getTinyAsrRuntimeStateForBase(baseUrl: string): TinyAsrRuntimeState {
  const base = normalizeTinyAsrBaseUrl(baseUrl);
  const state = getTinyAsrRuntimeState();
  return state.base === base ? state : { base, loaded: [], loading: [] };
}

export function setTinyAsrSink(next: TinyAsrWorkerSink | null): void {
  sink = next;
}

export function clearTinyAsrSink(expected: TinyAsrWorkerSink): void {
  if (sink === expected) sink = null;
}

function rejectWaiters(error: Error): void {
  if (pendingInit) {
    const pending = pendingInit;
    pendingInit = null;
    pending.reject(error);
  }
  for (const pending of pendingModels.values()) pending.reject(error);
  pendingModels.clear();
}

function resetWorker(options: { notifySink?: Error } = {}): void {
  generation++;
  const oldWorker = worker;
  worker = null;
  workerBase = null;
  targetBase = null;
  workerPromise = null;
  if (oldWorker) {
    oldWorker.onmessage = null;
    oldWorker.onerror = null;
    oldWorker.terminate();
  }
  rejectWaiters(options.notifySink ?? new Error("tinyasr worker was reset"));
  loadedModels.clear();
  loadingModels.clear();
  publish();
  if (options.notifySink) sink?.onError(options.notifySink);
}

function handleWorkerMessage(raw: unknown): void {
  const message = raw as {
    type?: string;
    file?: string;
    ev?: TinyAsrEvent[];
    text?: string;
  };
  if (message.type === "ready") {
    const pending = pendingInit;
    pendingInit = null;
    pending?.resolve();
  } else if (message.type === "loaded") {
    const file = message.file || "";
    if (file) loadedModels.add(file);
    const pending = pendingModels.get(file);
    if (pending) {
      pendingModels.delete(file);
      pending.resolve();
    }
    publish();
  } else if (message.type === "events") {
    if (Array.isArray(message.ev)) sink?.onEvents(message.ev);
  } else if (message.type === "stopped") {
    sink?.onStopped();
  } else if (message.type === "error") {
    resetWorker({ notifySink: new Error(message.text || "tinyasr failed") });
  }
}

function handleWorkerError(message: string): void {
  resetWorker({ notifySink: new Error(message || "tinyasr worker failed") });
}

async function createWorker(base: TinyAsrAssetUrls, expectedGeneration: number): Promise<void> {
  const [wasm, vad, para] = await Promise.all([
    fetchWasm([base.wasmRelaxed, base.wasm]),
    fetchGzip(base.vad),
    fetchGzip(base.para).catch(() => null),
  ]);
  if (expectedGeneration !== generation) throw abortError();
  const sourceUrl = URL.createObjectURL(new Blob([TINYASR_WORKER_SOURCE], { type: "text/javascript" }));
  let nextWorker: Worker;
  try {
    nextWorker = new Worker(sourceUrl);
  } catch (error) {
    URL.revokeObjectURL(sourceUrl);
    throw error;
  }
  const release = () => URL.revokeObjectURL(sourceUrl);
  nextWorker.addEventListener("message", release, { once: true });
  nextWorker.addEventListener("error", release, { once: true });
  nextWorker.onmessage = (event) => {
    if (worker !== nextWorker) return;
    handleWorkerMessage(event.data);
  };
  nextWorker.onerror = (event) => {
    if (worker !== nextWorker) return;
    handleWorkerError(event.message);
  };
  worker = nextWorker;
  const ready = new Promise<void>((resolve, reject) => {
    pendingInit = { resolve, reject };
  });
  nextWorker.postMessage(
    { type: "init", wasm, vad, para },
    para ? [wasm, vad, para] : [wasm, vad],
  );
  await ready;
}

export async function ensureTinyAsrEngine(baseUrl: string, signal?: AbortSignal): Promise<void> {
  const urls = tinyAsrAssetUrls(baseUrl, "");
  if (worker && workerBase === urls.base) return;
  if (workerPromise && targetBase === urls.base) {
    await waitWithSignal(workerPromise, signal);
    return;
  }
  resetWorker();
  targetBase = urls.base;
  const expectedGeneration = generation;
  const promise = createWorker(urls, expectedGeneration)
    .then(() => {
      if (expectedGeneration !== generation) throw abortError();
      workerBase = urls.base;
    })
    .catch((error) => {
      if (expectedGeneration === generation) resetWorker();
      throw error;
    })
    .finally(() => {
      if (workerPromise === promise) workerPromise = null;
    });
  workerPromise = promise;
  await waitWithSignal(promise, signal);
}

export async function preloadTinyAsrModel(
  baseUrl: string,
  modelFile: string,
  signal?: AbortSignal,
): Promise<void> {
  await ensureTinyAsrEngine(baseUrl, signal);
  if (loadedModels.has(modelFile)) return;
  let pending = loadingModels.get(modelFile);
  if (!pending) {
    const urls = tinyAsrAssetUrls(baseUrl, modelFile);
    pending = (async () => {
      const buffer = await fetchGzip(urls.model);
      const current = worker;
      if (!current) throw new Error("tinyasr worker is not ready");
      const loaded = new Promise<void>((resolve, reject) => {
        pendingModels.set(modelFile, { resolve, reject });
        current.postMessage({ type: "model", file: modelFile, buf: buffer }, [buffer]);
      });
      await loaded;
    })();
    loadingModels.set(modelFile, pending);
    publish();
    void pending.then(
      () => {
        loadingModels.delete(modelFile);
        publish();
      },
      () => {
        loadingModels.delete(modelFile);
        publish();
      },
    );
  }
  await waitWithSignal(pending, signal);
}

export function startTinyAsrSession(file: string, lang: string): void {
  if (!worker) throw new Error("tinyasr engine is not ready");
  worker.postMessage({ type: "start", file, lang });
}

export function pushTinyAsrAudio(chunk: Float32Array): void {
  if (!worker) return;
  worker.postMessage({ type: "audio", x: chunk }, [chunk.buffer]);
}

export function stopTinyAsrSession(): void {
  worker?.postMessage({ type: "stop" });
}

export function cancelTinyAsrSession(): void {
  worker?.postMessage({ type: "cancel" });
}
