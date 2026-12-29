"use client";

import { useEffect, useRef } from "react";

const SOUND_STORAGE_KEY = "sg-sound-enabled";

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let lastClickAt = 0;
let lastCopyAt = 0;
let suppressCloseUntil = 0;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if (prefersReducedMotion()) return false;
  try {
    const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
    // Enabled by default; users can mute anytime from Settings
    return saved !== "false";
  } catch {
    return true;
  }
}

export function setSoundEnabledStorage(enabled: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

/** Suppresses the automatic menu close cue right after selecting an item or navigating. */
export function markMenuSelecting(cooldownMs = 300) {
  suppressCloseUntil = performance.now() + cooldownMs;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = "sine",
  delaySec = 0
) {
  const t = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, t);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, t + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peakGain, t + Math.min(0.008, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + durationSec + 0.01);
}

/**
 * Subtle tactile hardware-like click (soft sine pop + micro filtered noise transient).
 */
export function playClickSound() {
  if (!isSoundEnabled()) return;
  const nowMs = performance.now();
  if (nowMs - lastClickAt < 40) return;
  lastClickAt = nowMs;

  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  const t = ctx.currentTime;

  playTone(ctx, 660, 185, 0.028, 0.08, "sine");

  // Tiny crisp surface tick
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(2600, t);
  filter.Q.setValueAtTime(2.2, t);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, t);
  noiseGain.gain.linearRampToValueAtTime(0.028, t + 0.0015);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.009);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(t);
  noise.stop(t + 0.012);
}

/**
 * Crisp neutral tick for selecting tabs, filter pills, and dropdown menu items.
 */
export function playSelectSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 520, 660, 0.045, 0.055, "sine");
  playTone(ctx, 1040, 1280, 0.032, 0.018, "triangle", 0.004);
}

/**
 * Light upward double-blip confirming a clipboard copy.
 */
export function playCopySound() {
  if (!isSoundEnabled()) return;
  const nowMs = performance.now();
  if (nowMs - lastCopyAt < 180) return;
  lastCopyAt = nowMs;

  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 587, 740, 0.055, 0.06, "sine", 0);
  playTone(ctx, 880, 1175, 0.075, 0.05, "triangle", 0.045);
}

/**
 * Warm ascending two-note pluck for saving or liking a skill.
 */
export function playSaveSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 440, 523, 0.08, 0.065, "sine", 0);
  playTone(ctx, 659, 784, 0.11, 0.05, "triangle", 0.055);
}

/**
 * Quiet descending pluck for removing a save or like.
 */
export function playUnsaveSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 520, 310, 0.085, 0.055, "sine", 0);
}

/**
 * Gentle airy chime for positive feedback toasts.
 */
export function playSuccessSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 523, 659, 0.09, 0.055, "sine", 0);
  playTone(ctx, 784, 1047, 0.14, 0.04, "sine", 0.06);
}

/**
 * Muted low double-thud for error notifications.
 */
export function playErrorSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 210, 155, 0.09, 0.07, "triangle", 0);
  playTone(ctx, 175, 125, 0.11, 0.06, "triangle", 0.095);
}

/**
 * Light, airy upward blip for menus, popovers, and dialogs opening.
 */
export function playMenuOpenSound() {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 290, 540, 0.088, 0.07, "sine", 0);
  playTone(ctx, 580, 940, 0.06, 0.02, "triangle", 0);
}

/**
 * Quiet downward settle for menus, popovers, and dialogs closing.
 */
export function playMenuCloseSound() {
  if (!isSoundEnabled()) return;
  if (performance.now() < suppressCloseUntil) return;
  const ctx = getContext();
  if (!ctx || ctx.state !== "running") return;

  playTone(ctx, 420, 195, 0.074, 0.055, "sine", 0);
}

/**
 * Plays menu open/close cues whenever a boolean open state transitions,
 * with a 16ms frame-sync delay so selection/navigation sounds win cleanly.
 */
export function useMenuSound(open: boolean) {
  const prevOpenRef = useRef(open);

  useEffect(() => {
    const prev = prevOpenRef.current;
    prevOpenRef.current = open;
    if (prev === open) return;
    const timer = window.setTimeout(() => {
      if (open) {
        playMenuOpenSound();
      } else {
        playMenuCloseSound();
      }
    }, 16);
    return () => window.clearTimeout(timer);
  }, [open]);
}
