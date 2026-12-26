import type { AccountPlan } from "./monthly-cap";

// Las métricas por sede, desde Clínica (PRODUCT.md, «Planes»).
const CLINIC_METRICS_PLANS: readonly AccountPlan[] = ["CLINICA", "RED"];

// La autogestión por link, desde Consultorio. Al bajar a Gratis los links ya
// enviados dejan de servir: se mira en cada pedido (PRODUCT.md, «Planes»).
const SELF_MANAGEMENT_PLANS: readonly AccountPlan[] = [
  "CONSULTORIO",
  "CLINICA",
  "RED",
];

export const includesSelfManagement = (plan: AccountPlan): boolean =>
  SELF_MANAGEMENT_PLANS.includes(plan);

export const includesClinicMetrics = (plan: AccountPlan): boolean =>
  CLINIC_METRICS_PLANS.includes(plan);
