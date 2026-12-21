"use client";

import { useRef, useState } from "react";
import { PAGE_BACKGROUNDS, type BackgroundKey } from "@/lib/backgrounds";

type Props = {
  variant: BackgroundKey;
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
};

export default function PageBackdrop({
  variant,
  children,
  className = "",
  interactive = true,
}: Props) {
  const cfg = PAGE_BACKGROUNDS[variant];
  const [imgFailed, setImgFailed] = useState(false);
  const bgRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;

    // Subtle parallax on background photo (no React re-renders)
    if (bgRef.current) {
      const tx = (xPct - 0.5) * -18;
      const ty = (yPct - 0.5) * -18;
      bgRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(1.06)`;
    }

    // Cursor spotlight glow
    if (glowRef.current) {
      glowRef.current.style.background = `radial-gradient(620px circle at ${
        xPct * 100
      }% ${yPct * 100}%, ${cfg.glow}, transparent 68%)`;
    }
  }

  function handleMouseLeave() {
    if (bgRef.current) {
      bgRef.current.style.transform = "translate3d(0, 0, 0) scale(1.03)";
    }
  }

  const showImage = Boolean(cfg.image) && !imgFailed;

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative min-h-[calc(100vh-4rem)] w-full overflow-x-clip ${className}`}
    >
      {/* Layer 1: fallback gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-30"
        style={{ background: cfg.fallback }}
      />

      {/* Layer 2: user's background image with smooth parallax */}
      {showImage && (
        <div
          ref={bgRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-20 transition-transform duration-500 ease-out will-change-transform"
          style={{ transform: "scale(1.03)" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cfg.image}
            alt=""
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        </div>
      )}

      {/* Layer 3: readability scrim */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 -z-10 ${cfg.overlay}`}
      />

      {/* Layer 4: interactive cursor spotlight */}
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 transition-[background] duration-300"
      />

      {/* Page content */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}