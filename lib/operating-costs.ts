import type { AnnualCostPlan } from "./operating-cost-types";

export function annualEquivalent(plan: Pick<AnnualCostPlan, "amount_per_occurrence" | "occurrences_per_year">): number | null {
  if (plan.amount_per_occurrence === null || plan.occurrences_per_year === null) return null;
  return Math.round(plan.amount_per_occurrence * 100) * plan.occurrences_per_year / 100;
}
function sumKnown(values: Array<number | null>): number | null {
  const entered = values.filter((value): value is number => value !== null);
  return entered.length ? entered.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100 : null;
}
export function annualCostSummary(plans: AnnualCostPlan[]) {
  const active = plans.filter((plan) => plan.active);
  const rates = active.filter((plan) => plan.cost_basis === "rate");
  const direct = rates.filter((plan) => plan.funding_method === "direct");
  const directAnnual = sumKnown(direct.map(annualEquivalent));
  return {
    known_annual: sumKnown(rates.map(annualEquivalent)),
    direct_annual: directAnnual,
    monthly_reserve: directAnnual === null ? null : Math.round(directAnnual * 100 / 12) / 100,
    quote_annual: sumKnown(active.filter((plan) => plan.cost_basis === "quote").map(annualEquivalent)),
    unknown_count: active.filter((plan) => plan.cost_basis === "unknown" || annualEquivalent(plan) === null).length,
  };
}
