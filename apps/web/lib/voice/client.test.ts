import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { BrowserVoiceAudio, OvertChatVoiceClient } from "./client";
import { OvertChatVoiceClient as SharedVoiceClient, type VoiceClientCallbacks } from "@overtchat/voice-client";

it("uses the shared interruption and transport controller", () => {
  expect(OvertChatVoiceClient.prototype).toBeInstanceOf(SharedVoiceClient);
});

type Processor = {
  port: { onmessage: (event: { data: unknown }) => void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};

// Web Audio with the shipped playback worklet running inside it, at whatever
// rate each context was opened with.
function installWebAudio(deviceRate: number, options: { refuseCustomRate?: boolean } = {}) {
  const worklet = readFileSync(path.resolve(__dirname, "../../public/voice/audio-playback.js"), "utf8");
  const players: { rate: number; processor: Processor }[] = [];
  const node = { connect() {}, disconnect() {} };
  class FakeAudioContext {
    sampleRate: number;
    state = "running";
    destination = node;
    audioWorklet = { addModule: async () => undefined };
    constructor(init: AudioContextOptions = {}) {
      if (init.sampleRate && options.refuseCustomRate) throw new Error("NotSupportedError");
      this.sampleRate = init.sampleRate ?? deviceRate;
    }
    createMediaStreamSource = () => node;
    createAnalyser = () => ({ ...node, fftSize: 0, smoothingTimeConstant: 0, getByteTimeDomainData() {} });
    close = async () => undefined;
  }
  class FakeAudioWorkletNode {
    port: { postMessage: (data: unknown) => void; onmessage: unknown } = { postMessage() {}, onmessage: null };
    connect() {}
    disconnect() {}
    constructor(context: FakeAudioContext, name: string) {
      if (name !== "overtchat-audio-playback") return;
      let Registered!: new () => Processor;
      class AudioWorkletProcessor { port = { onmessage: null }; }
      new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", worklet)(
        AudioWorkletProcessor,
        (_name: string, processor: new () => Processor) => { Registered = processor; },
        context.sampleRate,
      );
      const processor = new Registered();
      players.push({ rate: context.sampleRate, processor });
      this.port.postMessage = (data) => processor.port.onmessage({ data });
    }
  }
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [] }) } });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  return {
    // What the sound device is handed: the worklet's output, 128 frames at a time.
    render(frames: number) {
      const [{ rate, processor }] = players;
      const rendered = new Float32Array(frames);
      for (let at = 0; at + 128 <= frames; at += 128) {
        const block = new Float32Array(128);
        processor.process([], [[block]]);
        rendered.set(block, at);
      }
      return { rate, rendered };
    },
  };
}

// A second of 24 kHz speech-like signal with content above 8 kHz, as PCM16.
function speech() {
  const pcm = new Int16Array(24_000);
  for (let index = 0; index < pcm.length; index += 1) {
    const time = index / 24_000;
    pcm[index] = Math.round(9_000 * Math.sin(2 * Math.PI * 700 * time) + 9_000 * Math.sin(2 * Math.PI * 10_000 * time));
  }
  return pcm;
}

async function play(pcm: Int16Array) {
  const audio = new BrowserVoiceAudio({ onInputLevel() {}, onOutputLevel() {} } as unknown as VoiceClientCallbacks);
  await audio.start(() => undefined);
  audio.play(pcm.buffer.slice(0) as ArrayBuffer);
  return audio;
}

afterEach(() => vi.unstubAllGlobals());

it("hands 24 kHz speech to the browser sample for sample on a 48 kHz device", async () => {
  const webAudio = installWebAudio(48_000);
  const pcm = speech();
  const audio = await play(pcm);
  const { rate, rendered } = webAudio.render(pcm.length - (pcm.length % 128));
  expect(rate).toBe(24_000);
  // The first 32 frames carry the worklet's fade-in.
  for (let index = 32; index < rendered.length; index += 1) {
    const expected = pcm[index] < 0 ? pcm[index] / 0x8000 : pcm[index] / 0x7fff;
    if (rendered[index] !== Math.fround(expected)) throw new Error(`sample ${index} was changed`);
  }
  await audio.close();
});

it("still plays at the right speed where a 24 kHz context cannot be opened", async () => {
  const webAudio = installWebAudio(48_000, { refuseCustomRate: true });
  const pcm = speech();
  const audio = await play(pcm);
  const { rate, rendered } = webAudio.render(56_064);
  expect(rate).toBe(48_000);
  // One second of speech lasts one second of device frames, then silence.
  expect(Math.max(...rendered.slice(40_000, 47_000).map(Math.abs))).toBeGreaterThan(0.2);
  expect(Math.max(...rendered.slice(49_000).map(Math.abs))).toBeLessThan(0.001);
  await audio.close();
});
