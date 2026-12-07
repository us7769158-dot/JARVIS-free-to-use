export function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(byteLen / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    // Explicit 16-bit little-endian signed PCM
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

export function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate: number
): Float32Array {
  if (inputRate === targetRate || input.length === 0) {
    return input;
  }
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

export class VoiceAudioEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private analyserData = new Uint8Array(32);

  /**
   * Must be called synchronously inside the Call button click handler
   * so mobile browsers unlock AudioContext playback.
   */
  initAudioContextSync(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === "closed") {
      try {
        this.audioCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        this.audioCtx = new AudioContext();
      }
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.7;
      analyser.connect(this.audioCtx.destination);
      this.analyser = analyser;
      this.analyserData = new Uint8Array(analyser.frequencyBinCount);
      this.nextStartTime = this.audioCtx.currentTime;
    }

    if (this.audioCtx.state === "suspended") {
      void this.audioCtx.resume();
    }

    return this.audioCtx;
  }

  async startMic(
    onAudioChunk: (base64Pcm16: string) => void,
    onInputLevel: (rms: number) => void
  ): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone access is not supported in this browser.");
    }

    const ctx = this.initAudioContextSync();

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: { ideal: 16000 },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.micStream = stream;

    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    this.micSource = source;

    const processor = ctx.createScriptProcessor(2048, 1, 1);
    this.processor = processor;

    // Keep processor active without echoing mic audio to local speakers
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;
    this.muteGain = muteGain;

    const inputRate = ctx.sampleRate;
    processor.onaudioprocess = (event) => {
      const rawChannel = event.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < rawChannel.length; i++) {
        sum += rawChannel[i] * rawChannel[i];
      }
      const rms = Math.sqrt(sum / rawChannel.length);
      onInputLevel(Math.min(1, rms * 5));

      const pcm16k = downsampleFloat32(rawChannel, inputRate, 16000);
      onAudioChunk(float32ToBase64Pcm16(pcm16k));
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);
  }

  enqueueOutputAudio(
    base64Pcm: string,
    onPlaybackEmpty?: () => void,
    onAudioError?: (message: string) => void
  ): void {
    const ctx = this.audioCtx;
    const analyser = this.analyser;
    if (!ctx || !analyser) {
      onAudioError?.("Audio output is not initialized.");
      return;
    }

    try {
      if (ctx.state === "suspended") {
        void ctx.resume().catch((err) => {
          onAudioError?.(
            err instanceof Error ? err.message : "Audio playback is blocked."
          );
        });
      }

      const float32 = base64Pcm16ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      // Model outputs 16-bit little-endian PCM at 24000 Hz
      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.02, this.nextStartTime);
      this.nextStartTime = startAt + buffer.duration;

      this.activeSources.add(source);
      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0 && onPlaybackEmpty) {
          onPlaybackEmpty();
        }
      };
      source.start(startAt);
    } catch (err) {
      onAudioError?.(
        err instanceof Error ? err.message : "Failed to play voice audio."
      );
    }
  }

  interruptOutput(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources.clear();
    if (this.audioCtx) {
      this.nextStartTime = this.audioCtx.currentTime;
    }
  }

  hasActiveOutput(): boolean {
    return this.activeSources.size > 0;
  }

  getOutputAmplitude(): number {
    if (!this.analyser || this.activeSources.size === 0) return 0;
    this.analyser.getByteFrequencyData(this.analyserData);
    let total = 0;
    for (let i = 0; i < this.analyserData.length; i++) {
      total += this.analyserData[i];
    }
    return Math.min(1, total / (this.analyserData.length * 140));
  }

  stop(): void {
    this.interruptOutput();
    try {
      this.processor?.disconnect();
      this.micSource?.disconnect();
      this.muteGain?.disconnect();
    } catch {
      // ignore
    }
    this.processor = null;
    this.micSource = null;
    this.muteGain = null;

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.analyser = null;
    this.nextStartTime = 0;
  }
}
