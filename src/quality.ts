export type GlassQuality = "auto" | "low" | "medium" | "high";
export type ResolvedQuality = "low" | "medium" | "high";

let globalQuality: GlassQuality = "auto";
const listeners = new Set<() => void>();

export function parseQuality(value: string | null | undefined): GlassQuality | undefined {
  if (value === "auto" || value === "low" || value === "medium" || value === "high") return value;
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
  if (mode === "low" || mode === "medium" || mode === "high") return mode;
  return autoTier;
}

export function qualityToNumber(tier: ResolvedQuality): number {
  return tier === "high" ? 1 : tier === "medium" ? 0.5 : 0;
}

/** Tracks active frame work time (ms) and steps high -> medium -> low only on sustained overload (< 35fps). */
export class QualityMonitor {
  tier: ResolvedQuality = "high";
  private slowStreak = 0;
  private fastStreak = 0;

  sample(workMs: number): boolean {
    if (!Number.isFinite(workMs) || workMs <= 0 || workMs > 250) return false;
    if (this.tier !== "low" && workMs > 28) {
      this.slowStreak++;
      this.fastStreak = 0;
      if (this.slowStreak >= 45) {
        this.tier = this.tier === "high" ? "medium" : "low";
        this.slowStreak = 0;
        return true;
      }
      return false;
    }
    this.slowStreak = Math.max(0, this.slowStreak - 2);
    if (this.tier !== "high") {
      if (workMs < 10) {
        this.fastStreak++;
        if (this.fastStreak >= 25) {
          this.tier = this.tier === "low" ? "medium" : "high";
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
