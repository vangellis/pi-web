import {
  applyTinyAsrEvents,
  createTinyAsrTranscript,
  tinyAsrTranscriptText,
  type TinyAsrEvent,
  type TinyAsrTranscript,
} from "./tinyasr";
import {
  cancelTinyAsrSession,
  clearTinyAsrSink,
  ensureTinyAsrEngine,
  preloadTinyAsrModel,
  pushTinyAsrAudio,
  setTinyAsrSink,
  startTinyAsrSession,
  stopTinyAsrSession,
  type TinyAsrWorkerSink,
} from "./tinyasr-runtime";

export type DictationPhase = "idle" | "loading-engine" | "loading-model" | "recording" | "transcribing";

export interface DictationCallbacks {
  onPhase?: (phase: DictationPhase) => void;
  onPartial?: (text: string) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
}

export interface StartDictationOptions {
  baseUrl: string;
  language: string;
  modelFile: string;
}

interface MicrophoneRecorder {
  stream: MediaStream;
  ctx: AudioContext;
}

interface PendingStop {
  resolve: (text: string) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function abortError(): Error {
  const error = new Error("Dictation cancelled");
  error.name = "AbortError";
  return error;
}

export function isDictationAbort(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "name" in error
    && (error as { name?: unknown }).name === "AbortError";
}

const RESAMPLER_SOURCE = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("tinyasr-resampler",P)`;

async function openMicrophone(onChunk: (chunk: Float32Array) => void): Promise<MicrophoneRecorder> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone is not available");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
    const moduleUrl = URL.createObjectURL(new Blob([RESAMPLER_SOURCE], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(moduleUrl);
    } finally {
      URL.revokeObjectURL(moduleUrl);
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "tinyasr-resampler");
    node.port.onmessage = (event) => onChunk(event.data as Float32Array);
    source.connect(node);
    if (ctx.state === "suspended") await ctx.resume();
    return { stream, ctx };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    await ctx?.close().catch(() => {});
    throw error;
  }
}

function closeMicrophone(recorder: MicrophoneRecorder | null): void {
  if (!recorder) return;
  recorder.stream.getTracks().forEach((track) => track.stop());
  void recorder.ctx.close().catch(() => {});
}

export class TinyAsrDictation {
  private phase: DictationPhase = "idle";
  private recorder: MicrophoneRecorder | null = null;
  private transcript: TinyAsrTranscript = createTinyAsrTranscript();
  private lastPartial = "";
  private pendingStop: PendingStop | null = null;
  private abortController: AbortController | null = null;
  private sink: TinyAsrWorkerSink | null = null;
  private disposed = false;

  constructor(private readonly callbacks: DictationCallbacks = {}) {}

  getPhase(): DictationPhase {
    return this.phase;
  }

  private setPhase(phase: DictationPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.callbacks.onPhase?.(phase);
  }

  private clearSink(): void {
    if (this.sink) {
      clearTinyAsrSink(this.sink);
      this.sink = null;
    }
  }

  private closeRecorder(): void {
    closeMicrophone(this.recorder);
    this.recorder = null;
  }

  private handleEvents(events: TinyAsrEvent[]): void {
    if (this.disposed || events.length === 0) return;
    this.transcript = applyTinyAsrEvents(this.transcript, events);
    const text = tinyAsrTranscriptText(this.transcript);
    if (text === this.lastPartial) return;
    this.lastPartial = text;
    this.callbacks.onPartial?.(text);
  }

  private handleStopped(): void {
    const text = tinyAsrTranscriptText(this.transcript);
    const pending = this.pendingStop;
    this.pendingStop = null;
    this.clearSink();
    if (pending) {
      clearTimeout(pending.timer);
      pending.resolve(text);
    }
    if (!this.disposed) this.setPhase("idle");
  }

  private handleRuntimeError(error: Error): void {
    this.clearSink();
    const pending = this.pendingStop;
    this.pendingStop = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.closeRecorder();
    if (this.disposed) return;
    this.callbacks.onError?.(error.message);
    this.setPhase("idle");
  }

  private handleAudio(chunk: Float32Array): void {
    if (this.phase !== "recording" || this.disposed) return;
    let sum = 0;
    for (let index = 0; index < chunk.length; index++) {
      const sample = chunk[index];
      sum += sample * sample;
    }
    const rms = Math.sqrt(sum / Math.max(1, chunk.length));
    this.callbacks.onLevel?.(Math.min(1, Math.sqrt(rms * 8)));
    pushTinyAsrAudio(chunk);
  }

  async start(options: StartDictationOptions): Promise<void> {
    if (this.phase !== "idle" || this.disposed) return;
    const controller = new AbortController();
    this.abortController = controller;
    this.transcript = createTinyAsrTranscript();
    this.lastPartial = "";
    this.setPhase("loading-engine");
    try {
      await ensureTinyAsrEngine(options.baseUrl, controller.signal);
      if (controller.signal.aborted) throw abortError();
      this.setPhase("loading-model");
      await preloadTinyAsrModel(options.baseUrl, options.modelFile, controller.signal);
      if (controller.signal.aborted) throw abortError();
      const recorder = await openMicrophone((chunk) => this.handleAudio(chunk));
      if (controller.signal.aborted) {
        closeMicrophone(recorder);
        throw abortError();
      }
      this.recorder = recorder;
      const sink: TinyAsrWorkerSink = {
        onEvents: (events) => this.handleEvents(events),
        onStopped: () => this.handleStopped(),
        onError: (error) => this.handleRuntimeError(error),
      };
      this.sink = sink;
      setTinyAsrSink(sink);
      startTinyAsrSession(options.modelFile, options.language);
      this.setPhase("recording");
    } catch (error) {
      this.closeRecorder();
      this.abortController = null;
      this.clearSink();
      if (!isDictationAbort(error) && !this.disposed) this.setPhase("idle");
      throw error;
    }
  }

  async stop(): Promise<string> {
    if (this.phase !== "recording") return "";
    this.setPhase("transcribing");
    this.closeRecorder();
    const result = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingStop?.resolve !== resolve) return;
        this.pendingStop = null;
        this.clearSink();
        cancelTinyAsrSession();
        this.setPhase("idle");
        reject(new Error("Dictation timed out"));
      }, 60_000);
      this.pendingStop = { resolve, reject, timer };
      stopTinyAsrSession();
    });
    return result;
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.closeRecorder();
    const pending = this.pendingStop;
    this.pendingStop = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(abortError());
    }
    this.clearSink();
    cancelTinyAsrSession();
    this.transcript = createTinyAsrTranscript();
    this.lastPartial = "";
    if (!this.disposed) this.setPhase("idle");
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
  }
}
