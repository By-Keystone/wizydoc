import type { AccountPlan } from "./monthly-cap";

// Las métricas por sede, desde Clínica (PRODUCT.md, «Planes»).
const CLINIC_METRICS_PLANS: readonly AccountPlan[] = ["CLINICA", "RED"];

export const includesClinicMetrics = (plan: AccountPlan): boolean =>
  CLINIC_METRICS_PLANS.includes(plan);
