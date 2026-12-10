/**
 * Pure-browser 16 kHz mono 16-bit PCM WAV voice recorder with automatic
 * MediaRecorder fallback. Standard RIFF WAV avoids WebM/Opus header quirks
 * across Chrome, Brave, Edge, Firefox, and Safari when uploading to Gemini.
 */

const TARGET_SAMPLE_RATE = 16000;

export function downsampleFloat32(
  samples: Float32Array,
  inputSampleRate: number,
  outputSampleRate = TARGET_SAMPLE_RATE
): Float32Array {
  if (
    outputSampleRate >= inputSampleRate ||
    samples.length === 0 ||
    inputSampleRate <= 0
  ) {
    return samples;
  }

  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(
      samples.length,
      Math.round((offsetResult + 1) * ratio)
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += samples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

/**
 * Encodes mono Float32 PCM samples (-1..1) into a valid 16-bit RIFF WAVE buffer.
 */
export function encodePcmToWav(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataByteLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return buffer;
}

export interface RecordedClip {
  blob: Blob;
  filename: string;
  peakAmplitude: number;
}

export interface ActiveVoiceRecorder {
  stop: () => Promise<RecordedClip>;
  cancel: () => void;
}

function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function pickMediaRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

function stopStreamTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * Starts capturing microphone audio as 16 kHz mono PCM WAV (falling back to
 * MediaRecorder only when Web Audio API is unavailable).
 */
export async function startVoiceRecording(): Promise<ActiveVoiceRecorder> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    throw new Error("UNSUPPORTED_BROWSER");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AudioCtx =
    typeof window !== "undefined"
      ? (window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext)
      : undefined;

  if (AudioCtx) {
    const audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => undefined);
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    const chunks: Float32Array[] = [];
    let peakAmplitude = 0;
    let closed = false;

    processor.onaudioprocess = (event) => {
      if (closed) return;
      const channel = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(channel.length);
      for (let i = 0; i < channel.length; i++) {
        const v = channel[i];
        copy[i] = v;
        const abs = Math.abs(v);
        if (abs > peakAmplitude) peakAmplitude = abs;
      }
      chunks.push(copy);
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioCtx.destination);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      try {
        processor.disconnect();
        source.disconnect();
        silentGain.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
      stopStreamTracks(stream);
      void audioCtx.close().catch(() => undefined);
    };

    return {
      stop: async () => {
        const inputRate = audioCtx.sampleRate || 48000;
        cleanup();
        const merged = mergeFloat32Chunks(chunks);
        const downsampled = downsampleFloat32(
          merged,
          inputRate,
          TARGET_SAMPLE_RATE
        );
        const wavBuffer = encodePcmToWav(downsampled, TARGET_SAMPLE_RATE);
        return {
          blob: new Blob([wavBuffer], { type: "audio/wav" }),
          filename: "jarvis-command.wav",
          peakAmplitude,
        };
      },
      cancel: () => {
        cleanup();
      },
    };
  }

  // Fallback: MediaRecorder
  if (typeof MediaRecorder === "undefined") {
    stopStreamTracks(stream);
    throw new Error("UNSUPPORTED_BROWSER");
  }

  const mimeType = pickMediaRecorderMime();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  recorder.start(250);

  return {
    stop: () =>
      new Promise<RecordedClip>((resolve) => {
        recorder.onstop = () => {
          const finalMime = recorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunks, { type: finalMime });
          stopStreamTracks(stream);
          resolve({
            blob,
            filename: finalMime.includes("mp4")
              ? "jarvis-command.m4a"
              : "jarvis-command.webm",
            peakAmplitude: blob.size > 0 ? 1 : 0,
          });
        };
        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          stopStreamTracks(stream);
          resolve({
            blob: new Blob(chunks, { type: mimeType || "audio/webm" }),
            filename: "jarvis-command.webm",
            peakAmplitude: 0,
          });
        }
      }),
    cancel: () => {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      stopStreamTracks(stream);
    },
  };
}
