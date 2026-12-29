"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { playErrorSound, playSuccessSound } from "@/lib/sound";

export type ToastTone = "success" | "info" | "error";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timerRef = useRef<number | null>(null);
  const idRef = useRef(0);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = "info", durationMs = 2600) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      if (tone === "success") playSuccessSound();
      else if (tone === "error") playErrorSound();
      const nextId = ++idRef.current;
      setToast({ id: nextId, message, tone });
      timerRef.current = window.setTimeout(() => {
        setToast((curr) => (curr?.id === nextId ? null : curr));
        timerRef.current = null;
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[100] flex justify-center px-4"
      >
        <AnimatePresence mode="wait">
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              role={toast.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto inline-flex max-w-[min(92vw,440px)] items-center gap-2.5 rounded-full border border-border bg-foreground px-4 py-2.5 text-[13.5px] font-medium text-background shadow-[0_14px_34px_-10px_rgba(0,0,0,0.35)]"
            >
              {toast.tone === "success" ? (
                <CheckCircle2
                  size={15}
                  strokeWidth={2.2}
                  aria-hidden="true"
                  className="shrink-0 text-emerald-400"
                />
              ) : toast.tone === "error" ? (
                <AlertCircle
                  size={15}
                  strokeWidth={2.2}
                  aria-hidden="true"
                  className="shrink-0 text-rose-400"
                />
              ) : (
                <Info
                  size={15}
                  strokeWidth={2.2}
                  aria-hidden="true"
                  className="shrink-0 text-blue-300"
                />
              )}
              <span className="min-w-0 truncate">{toast.message}</span>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Dismiss notification"
                className="-mr-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-background/70 transition-colors hover:bg-background/15 hover:text-background"
              >
                <X size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
