"use client";

import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { SkyDriver } from "@/components/sky/sky-driver";
import { usePrefs } from "@/store/prefs-store";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    usePrefs.getState().load();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);

  usePlainMode();

  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 420, damping: 38 }}>
      <SkyDriver />
      {children}
    </MotionConfig>
  );
}

/** Minimal mode swaps the live sky for a flat light or dark background. */
function usePlainMode() {
  const plain = usePrefs((s) => (s.loaded ? (s.minimal ? s.plainTheme : null) : undefined));
  useEffect(() => {
    // Until the prefs load, keep whatever the boot script set.
    if (plain === undefined) return;
    const root = document.documentElement;
    if (plain) root.dataset.plain = plain;
    else delete root.dataset.plain;
    const bg = plain ? getComputedStyle(root).getPropertyValue("--plain-bg").trim() : "";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta && bg) meta.content = bg;
  }, [plain]);
}
