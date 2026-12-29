"use client";

import { useEffect } from "react";
import { playClickSound } from "@/lib/sound";

const INTERACTIVE_SELECTOR =
  'button, a[href], summary, [role="tab"], [role="button"], [role="switch"]';
const TAP_MOVE_THRESHOLD_PX = 8;

function isEligibleControl(target: EventTarget | null): HTMLElement | null {
  const node = target as HTMLElement | null;
  if (!node || typeof node.closest !== "function") return null;
  const el = node.closest<HTMLElement>(INTERACTIVE_SELECTOR);
  if (!el) return null;
  if (el.hasAttribute("data-no-sound")) return null;
  if ((el as HTMLButtonElement).disabled) return null;
  if (el.getAttribute("aria-disabled") === "true") return null;
  // Menu/dialog toggle buttons play open/close cues instead of a plain click
  if (el.getAttribute("aria-haspopup") === "dialog") return null;
  if (el.getAttribute("aria-haspopup") === "menu") return null;
  return el;
}

/**
 * Global listener that plays a subtle tactile click on interactive controls.
 * - Mouse: fires immediately on pointerdown for zero-latency feedback.
 * - Touch/pen: waits for pointerup and cancels if the user moved or scrolled,
 *   so scrolling never triggers accidental tap sounds.
 */
export function SoundEffectsProvider() {
  useEffect(() => {
    let pendingTap: {
      pointerId: number;
      startX: number;
      startY: number;
      cancelled: boolean;
    } | null = null;

    function cancelPending() {
      if (pendingTap) pendingTap.cancelled = true;
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.pointerType === "mouse") {
        if (event.button !== 0) return;
        if (isEligibleControl(event.target)) {
          playClickSound();
        }
        return;
      }

      // Touch or pen: defer until pointerup so scroll/drag gestures stay silent
      if (!isEligibleControl(event.target)) {
        pendingTap = null;
        return;
      }
      pendingTap = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        cancelled: false,
      };
    }

    function handlePointerMove(event: PointerEvent) {
      if (!pendingTap || pendingTap.cancelled) return;
      if (event.pointerId !== pendingTap.pointerId) return;
      const dx = Math.abs(event.clientX - pendingTap.startX);
      const dy = Math.abs(event.clientY - pendingTap.startY);
      if (dx > TAP_MOVE_THRESHOLD_PX || dy > TAP_MOVE_THRESHOLD_PX) {
        pendingTap.cancelled = true;
      }
    }

    function handlePointerUp(event: PointerEvent) {
      if (!pendingTap) return;
      if (event.pointerId !== pendingTap.pointerId) return;
      const shouldPlay = !pendingTap.cancelled;
      pendingTap = null;
      if (shouldPlay && isEligibleControl(event.target)) {
        playClickSound();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
      passive: true,
    });
    document.addEventListener("pointermove", handlePointerMove, {
      capture: true,
      passive: true,
    });
    document.addEventListener("pointerup", handlePointerUp, {
      capture: true,
      passive: true,
    });
    document.addEventListener("pointercancel", cancelPending, {
      capture: true,
      passive: true,
    });
    window.addEventListener("scroll", cancelPending, {
      capture: true,
      passive: true,
    });

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, {
        capture: true,
      });
      document.removeEventListener("pointermove", handlePointerMove, {
        capture: true,
      });
      document.removeEventListener("pointerup", handlePointerUp, {
        capture: true,
      });
      document.removeEventListener("pointercancel", cancelPending, {
        capture: true,
      });
      window.removeEventListener("scroll", cancelPending, {
        capture: true,
      });
    };
  }, []);

  return null;
}
