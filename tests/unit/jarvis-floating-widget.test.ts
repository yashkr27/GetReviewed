import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PencilRoboIcon } from "@/components/PencilRoboIcon";
import { JarvisPanel } from "@/components/JarvisPanel";
import {
  AUTO_STOP_SILENCE_MS,
  createSilenceTracker,
  downsampleFloat32,
  encodePcmToWav,
  trimAudioSilence,
} from "@/lib/ai/audio-recorder";
import { normalizeAudioMimeType } from "@/lib/ai/config";
import {
  WIDGET_SIZE,
  clampWidgetPosition,
  computePopoverPlacement,
  getDefaultWidgetPosition,
  isDragGesture,
} from "@/lib/ai/floating-widget";

describe("Floating pencil-robot Jarvis widget & WAV recorder", () => {
  it("clamps dragged launcher positions safely inside viewport bounds", () => {
    const def = getDefaultWidgetPosition(1280, 800);
    expect(def).toEqual({ x: 1280 - WIDGET_SIZE - 24, y: 800 - WIDGET_SIZE - 24 });

    // Dragging beyond top-left clamps to viewport margin (16, 16)
    expect(clampWidgetPosition(-100, -40, 1280, 800)).toEqual({ x: 16, y: 16 });

    // Dragging beyond bottom-right clamps cleanly inside viewport
    expect(clampWidgetPosition(5000, 3000, 1280, 800)).toEqual({
      x: 1280 - WIDGET_SIZE - 16,
      y: 800 - WIDGET_SIZE - 16,
    });
  });

  it("flips chatbot popover placement cleanly for bottom-right and top-left quadrants", () => {
    const bottomRight = computePopoverPlacement({
      buttonX: 1200,
      buttonY: 720,
      viewportW: 1280,
      viewportH: 800,
      panelW: 384,
      panelH: 500,
    });
    expect(bottomRight.vertical).toBe("above");
    expect(bottomRight.horizontal).toBe("left");
    expect(bottomRight.transformOrigin).toBe("bottom right");
    expect(bottomRight.left).toBeGreaterThanOrEqual(16);
    expect(bottomRight.top).toBeGreaterThanOrEqual(16);

    const topLeft = computePopoverPlacement({
      buttonX: 16,
      buttonY: 16,
      viewportW: 1280,
      viewportH: 800,
      panelW: 384,
      panelH: 500,
    });
    expect(topLeft.vertical).toBe("below");
    expect(topLeft.horizontal).toBe("right");
    expect(topLeft.transformOrigin).toBe("top left");
    expect(topLeft.left).toBe(16);
    expect(topLeft.top).toBe(16 + WIDGET_SIZE + 12);
  });

  it("distinguishes click taps from drag gestures", () => {
    expect(isDragGesture(100, 100, 103, 102)).toBe(false);
    expect(isDragGesture(100, 100, 112, 100)).toBe(true);
  });

  it("encodes 16 kHz mono PCM samples into a valid RIFF/WAVE header and normalizes video/webm", () => {
    const input48k = new Float32Array(480);
    for (let i = 0; i < input48k.length; i++) {
      input48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }
    const down16k = downsampleFloat32(input48k, 48000, 16000);
    expect(down16k.length).toBe(160);

    const wav = encodePcmToWav(down16k, 16000);
    expect(wav.byteLength).toBe(44 + down16k.length * 2);

    const view = new DataView(wav);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11)
    );
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(22, true)).toBe(1);
    expect(normalizeAudioMimeType("video/webm;codecs=opus")).toBe("audio/webm");
  });

  it("renders the pencil-art robot icon inside the floating circular Jarvis launcher", () => {
    const iconHtml = renderToStaticMarkup(React.createElement(PencilRoboIcon));
    expect(iconHtml).toContain('stroke="#0F2854"');
    expect(iconHtml).toContain('fill="#FAC212"');

    const panelHtml = renderToStaticMarkup(
      React.createElement(JarvisPanel, {
        role: "manager",
        accountKey: "manager:Ananya Verma",
        viewState: { selectedMonth: "2026-12" },
        viewRevision: 0,
        draftRevision: 0,
        onExecuteNavigate: async () => ({ ok: true }),
      })
    );
    expect(panelHtml).toContain("jarvis-fab");
    expect(panelHtml).toContain("Open Jarvis assistant (drag to move anywhere)");
    expect(panelHtml).toContain('stroke="#0F2854"');
  });

  it("auto-stops recording after 3.5s of silence following speech and resets if speech resumes", () => {
    const tracker = createSilenceTracker({ startedAtMs: 0 });

    // Initial quiet calibration (0..200ms)
    expect(tracker.update(0.002, 100).shouldAutoStop).toBe(false);
    expect(tracker.update(0.002, 200).shouldAutoStop).toBe(false);

    // User speaks (300ms..600ms)
    tracker.update(0.08, 300);
    const speaking = tracker.update(0.09, 500);
    expect(speaking.hasSpeech).toBe(true);
    expect(speaking.shouldAutoStop).toBe(false);

    // Brief 2s pause -> shows silence progress, does NOT auto-stop yet
    const midPause = tracker.update(0.002, 2500);
    expect(midPause.silenceProgress).toBeGreaterThan(0);
    expect(midPause.shouldAutoStop).toBe(false);

    // User resumes speaking -> resets silence timer cleanly
    const resumed = tracker.update(0.07, 2700);
    expect(resumed.silenceMs).toBe(0);
    expect(resumed.silenceProgress).toBe(0);

    // User stops speaking for >= 3.5s -> triggers auto-stop!
    const done = tracker.update(0.001, 2700 + AUTO_STOP_SILENCE_MS + 10);
    expect(done.shouldAutoStop).toBe(true);
    expect(done.isInitialTimeout).toBe(false);

    // Initial silence with zero speech triggers initial timeout at 8s
    const silentTracker = createSilenceTracker({ startedAtMs: 0 });
    const timedOut = silentTracker.update(0.001, 8100);
    expect(timedOut.shouldAutoStop).toBe(true);
    expect(timedOut.isInitialTimeout).toBe(true);
  });

  it("trims trailing silence before encoding WAV to minimize upload and latency", () => {
    const sampleRate = 16000;
    // 1s silence + 1s active speech + 3.5s trailing silence = 5.5s total
    const totalSamples = new Float32Array(Math.floor(sampleRate * 5.5));
    for (let i = sampleRate; i < sampleRate * 2; i++) {
      totalSamples[i] = Math.sin((2 * Math.PI * 300 * i) / sampleRate) * 0.25;
    }

    const trimmed = trimAudioSilence(totalSamples, sampleRate);
    // Should be ~1.44s (1s speech + 220ms pad on each side), way shorter than 5.5s
    expect(trimmed.length).toBeLessThan(sampleRate * 2);
    expect(trimmed.length).toBeGreaterThan(sampleRate);
  });
});
