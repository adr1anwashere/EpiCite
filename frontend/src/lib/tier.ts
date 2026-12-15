/**
 * Canonical integrity tier helpers (ui.md §2.2).
 * Single source of truth so graph nodes, KPI gauge, pills, and exports always agree.
 */

export type Tier = "comp" | "cont" | "watch" | "ver";

export type RiskTierLabel =
  | "Compromised"
  | "Contested"
  | "Watchlist"
  | "Verified";

export const tierOf = (score: number): Tier =>
  score < 25 ? "comp" : score < 50 ? "cont" : score < 75 ? "watch" : "ver";

export const TIER_LABEL: Record<Tier, RiskTierLabel> = {
  comp: "Compromised",
  cont: "Contested",
  watch: "Watchlist",
  ver: "Verified",
};

export interface TierCssVars {
  ink: string;
  soft: string;
  text: string;
}

export const TIER_CSS_VARS: Record<Tier, TierCssVars> = {
  comp: { ink: "var(--comp)", soft: "var(--compS)", text: "var(--compT)" },
  cont: { ink: "var(--cont)", soft: "var(--contS)", text: "var(--contT)" },
  watch: { ink: "var(--watch)", soft: "var(--watchS)", text: "var(--watchT)" },
  ver: { ink: "var(--ver)", soft: "var(--verS)", text: "var(--verT)" },
};
