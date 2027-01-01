"use client";
import { OvertChatVoiceClient as VoiceClient, type VoiceAudio, type VoiceClientCallbacks } from "@overtchat/voice-client";
import type { VoiceSessionGrant } from "@overtchat/shared";
import { apiUrl } from "@/lib/api-url";
export type { VoiceClientStatus, VoiceClientCallbacks } from "@overtchat/voice-client";
const AUDIO_SAMPLE_RATE = 24_000;
const MIC_CHUNK_MS = 40;

export class OvertChatVoiceClient extends VoiceClient {
  constructor(grant: VoiceSessionGrant, callbacks: VoiceClientCallbacks) {
    super(grant, callbacks, {
      audio: new BrowserVoiceAudio(callbacks),
      websocketUrl: (path) => {
        const url = new URL(apiUrl(path), window.location.href);
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        return url.href;
      },
      fetch: (path, init) => fetch(apiUrl(path), init),
    });
  }
}

// Speech arrives at 24 kHz. A context at that rate plays it as it came and
// leaves the conversion to the device rate to the browser, as for any other
// audio on the page. A browser that cannot open one gets null, and the
// playback worklet converts on the microphone's context instead.
function createPlaybackContext(): AudioContext | null {
  try {
    return new AudioContext({ latencyHint: "interactive", sampleRate: AUDIO_SAMPLE_RATE });
  } catch {
    return null;
  }
}

export class BrowserVoiceAudio implements VoiceAudio {
  private audioContext: AudioContext | null = null;
  private playbackContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private capture: AudioWorkletNode | null = null;
  private playback: AudioWorkletNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputMeterFrame: number | null = null;
  private closing = false;
  private muted = false;
  private onCapture?: (data: ArrayBuffer) => void;
  constructor(private readonly callbacks: VoiceClientCallbacks) {}
  async start(onAudio: (data: ArrayBuffer) => void) {
    this.onCapture = onAudio;
    this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    } });
    if (this.closing) return this.close();
    await this.setupAudio();
    if (this.closing) await this.close();
  }
  setMuted(muted: boolean) {
    this.muted = muted;
    this.capture?.port.postMessage({ kind: "enable", value: !muted });
    for (const track of this.mediaStream?.getAudioTracks() ?? []) track.enabled = !muted;
  }
  play(buffer: ArrayBuffer) {
    if (!this.playback || this.closing) return;
    const view = new DataView(buffer);
    const samples = new Float32Array(buffer.byteLength / 2);
    for (let index = 0; index < samples.length; index += 1) {
      const sample = view.getInt16(index * 2, true);
      samples[index] = sample < 0 ? sample / 0x8000 : sample / 0x7fff;
    }
    this.playback.port.postMessage({ kind: "audio", samples }, [samples.buffer]);
  }
  clear() { this.playback?.port.postMessage({ kind: "clear" }); }
  async close() {
    this.closing = true;
    this.clear();
    for (const node of [
      this.capture,
      this.playback,
      this.outputAnalyser,
      this.source,
    ]) {
      try {
        node?.disconnect();
      } catch {}
    }
    this.capture = null;
    this.playback = null;
    this.outputAnalyser = null;
    this.source = null;
    if (this.outputMeterFrame !== null) {
      cancelAnimationFrame(this.outputMeterFrame);
      this.outputMeterFrame = null;
    }
    for (const track of this.mediaStream?.getTracks() ?? []) track.stop();
    this.mediaStream = null;
    const contexts = new Set([this.audioContext, this.playbackContext]);
    this.audioContext = null;
    this.playbackContext = null;
    await Promise.all([...contexts].map((context) => context?.close().catch(() => undefined)));
  }
  private async setupAudio(): Promise<void> {
    // The microphone stays on a device-rate context: not every browser
    // accepts a microphone stream on a context at another rate.
    const context = new AudioContext({ latencyHint: "interactive" });
    this.audioContext = context;
    const playbackContext = createPlaybackContext() ?? context;
    this.playbackContext = playbackContext;
    for (const each of new Set([context, playbackContext])) {
      if (each.state === "suspended") await each.resume();
    }
    await Promise.all([
      context.audioWorklet.addModule("/voice/mic-capture.js"),
      playbackContext.audioWorklet.addModule("/voice/audio-playback.js"),
    ]);
    this.source = context.createMediaStreamSource(this.mediaStream!);
    this.capture = new AudioWorkletNode(context, "overtchat-mic-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      processorOptions: { chunkMs: MIC_CHUNK_MS },
    });
    this.capture.port.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data instanceof ArrayBuffer) {
        if (!this.muted) this.onCapture?.(event.data);
      } else if (
        event.data &&
        typeof event.data === "object" &&
        "level" in event.data &&
        typeof event.data.level === "number"
      ) {
        this.callbacks.onInputLevel(event.data.level);
      }
    };
    this.source.connect(this.capture);

    this.playback = new AudioWorkletNode(playbackContext, "overtchat-audio-playback", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.playback.port.postMessage({ kind: "config", inputRate: AUDIO_SAMPLE_RATE });
    this.outputAnalyser = playbackContext.createAnalyser();
    this.outputAnalyser.fftSize = 256;
    this.outputAnalyser.smoothingTimeConstant = 0.72;
    this.playback.connect(this.outputAnalyser);
    this.outputAnalyser.connect(playbackContext.destination);
    this.startOutputMeter();
  }

  private startOutputMeter(): void {
    const analyser = this.outputAnalyser;
    if (!analyser) return;
    const samples = new Uint8Array(analyser.fftSize);
    let smoothed = 0;
    let lastUpdate = 0;
    const update = () => {
      if (this.closing || this.outputAnalyser !== analyser) return;
      analyser.getByteTimeDomainData(samples);
      let sumSquares = 0;
      for (const sample of samples) {
        const normalized = (sample - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const target = Math.min(1, Math.sqrt(sumSquares / samples.length) * 5);
      smoothed += (target - smoothed) * (target > smoothed ? 0.55 : 0.16);
      const now = performance.now();
      if (now - lastUpdate >= 32) {
        this.callbacks.onOutputLevel(smoothed);
        lastUpdate = now;
      }
      this.outputMeterFrame = requestAnimationFrame(update);
    };
    this.outputMeterFrame = requestAnimationFrame(update);
  }

}
