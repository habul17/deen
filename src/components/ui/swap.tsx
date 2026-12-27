"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Text that changes smoothly: when `id` changes, the old text drifts away while the new one settles in.
 * A new `text` under the same `id` is shown as is. The first text appears without motion.
 */
export function Swap({ id, text, className, children }: { id: string; text: string; className?: string; children?: (text: string) => ReactNode }) {
  const [current, setCurrent] = useState({ id, text });
  const [old, setOld] = useState<{ id: string; text: string } | null>(null);
  const [moved, setMoved] = useState(false);
  if (current.id !== id) {
    setOld(current);
    setMoved(true);
  }
  if (current.id !== id || current.text !== text) setCurrent({ id, text });
  const render = children ?? ((t: string) => t);

  return (
    <span className={cn("relative inline-block whitespace-nowrap", className)}>
      {old && (
        <span key={`old-${old.id}`} aria-hidden className="swap-out absolute top-0 left-0" onAnimationEnd={() => setOld(null)}>
          {render(old.text)}
        </span>
      )}
      <span key={id} className={cn("inline-block", moved && "swap-in")}>
        {render(text)}
      </span>
    </span>
  );
}
