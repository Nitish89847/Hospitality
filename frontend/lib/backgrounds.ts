export type BackgroundKey =
  | "landing"
  | "login"
  | "register"
  | "patient"
  | "provider"
  | "hospital"
  | "journey";

export type BackgroundConfig = {
  /** Put files in frontend/public/images/ and reference as "/images/your-file.jpg",
   *  OR paste any https:// image URL here. Leave "" to use only the gradient. */
  image: string;
  /** Tailwind gradient shown behind/without the image (prevents broken look) */
  fallback: string;
  /** Translucent scrim above the photo so text and cards stay crisp */
  overlay: string;
  /** Cursor spotlight glow color (rgba) */
  glow: string;
};

export const PAGE_BACKGROUNDS: Record<BackgroundKey, BackgroundConfig> = {
  landing: {
    image: "/images/landing-bg.jpg",
    fallback:
      "linear-gradient(135deg, #06282b 0%, #0b3b44 45%, #0f172a 100%)",
    overlay:
      "bg-gradient-to-br from-slate-950/78 via-teal-950/68 to-slate-950/82",
    glow: "rgba(45, 212, 191, 0.18)",
  },
  login: {
    image: "/images/login-bg.jpg",
    fallback:
      "linear-gradient(140deg, #082f49 0%, #0f3d3e 55%, #0f172a 100%)",
    overlay:
      "bg-gradient-to-br from-slate-950/75 via-teal-950/65 to-slate-950/80",
    glow: "rgba(56, 189, 248, 0.18)",
  },
  register: {
    image: "/images/register-bg.jpg",
    fallback:
      "linear-gradient(140deg, #0b3b44 0%, #0f172a 60%, #11324d 100%)",
    overlay:
      "bg-gradient-to-br from-slate-950/78 via-slate-900/68 to-teal-950/78",
    glow: "rgba(45, 212, 191, 0.16)",
  },
  patient: {
    image: "/images/patient-bg.jpg",
    fallback:
      "linear-gradient(160deg, #ecfeff 0%, #f0fdfa 45%, #f1f5f9 100%)",
    overlay:
      "bg-gradient-to-br from-white/82 via-teal-50/78 to-slate-100/86 backdrop-blur-[2px]",
    glow: "rgba(13, 148, 136, 0.10)",
  },
  provider: {
    image: "/images/provider-bg.jpg",
    fallback:
      "linear-gradient(160deg, #eef2ff 0%, #f1f5f9 50%, #ecfeff 100%)",
    overlay:
      "bg-gradient-to-br from-white/84 via-slate-50/80 to-indigo-50/82 backdrop-blur-[2px]",
    glow: "rgba(15, 118, 110, 0.10)",
  },
  hospital: {
    image: "/images/hospital-bg.jpg",
    fallback:
      "linear-gradient(160deg, #f0f9ff 0%, #f0fdfa 55%, #f8fafc 100%)",
    overlay:
      "bg-gradient-to-br from-white/84 via-sky-50/78 to-teal-50/82 backdrop-blur-[2px]",
    glow: "rgba(14, 165, 233, 0.10)",
  },
  journey: {
    image: "/images/journey-bg.jpg",
    fallback:
      "linear-gradient(160deg, #f0fdfa 0%, #f8fafc 50%, #e0f2fe 100%)",
    overlay:
      "bg-gradient-to-br from-white/80 via-teal-50/76 to-sky-50/84 backdrop-blur-[2px]",
    glow: "rgba(20, 184, 166, 0.12)",
  },
};