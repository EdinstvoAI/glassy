export type GlassQuality = "auto" | "low" | "high";
export type ResolvedQuality = "low" | "high";

let globalQuality: GlassQuality = "auto";
const listeners = new Set<() => void>();

export function parseQuality(value: string | null | undefined): GlassQuality | undefined {
  if (value === "auto" || value === "low" || value === "high") return value;
  return undefined;
}

export function onGlassQualityChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setGlassQuality(quality: GlassQuality) {
  const next = parseQuality(quality) ?? "auto";
  if (next === globalQuality) return;
  globalQuality = next;
  for (const listener of listeners) listener();
}

export function getGlassQuality(): GlassQuality {
  return globalQuality;
}

export function resolveQuality(local: GlassQuality | null | undefined, autoTier: ResolvedQuality): ResolvedQuality {
  const mode = local ?? globalQuality;
  if (mode === "low" || mode === "high") return mode;
  return autoTier;
}

/** Tracks active frame work time (ms) and steps down to "low" only on severe, sustained overload (< 35fps). */
export class QualityMonitor {
  tier: ResolvedQuality = "high";
  private slowStreak = 0;
  private fastStreak = 0;

  sample(workMs: number): boolean {
    if (!Number.isFinite(workMs) || workMs <= 0 || workMs > 250) return false;
    if (this.tier === "high") {
      if (workMs > 28) {
        this.slowStreak++;
        if (this.slowStreak >= 45) {
          this.tier = "low";
          this.slowStreak = 0;
          this.fastStreak = 0;
          return true;
        }
      } else {
        this.slowStreak = Math.max(0, this.slowStreak - 2);
      }
    } else {
      if (workMs < 10) {
        this.fastStreak++;
        if (this.fastStreak >= 25) {
          this.tier = "high";
          this.slowStreak = 0;
          this.fastStreak = 0;
          return true;
        }
      } else {
        this.fastStreak = Math.max(0, this.fastStreak - 1);
      }
    }
    return false;
  }

  reset() {
    this.tier = "high";
    this.slowStreak = 0;
    this.fastStreak = 0;
  }
}
