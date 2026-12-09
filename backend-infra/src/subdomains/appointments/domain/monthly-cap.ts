// Los planes de la cuenta, como los escribe `accounts`.
export type AccountPlan = "FREE" | "CONSULTORIO" | "CLINICA" | "RED";

// Citas al mes de cada plan (PRODUCT.md, «Planes»). `null`: sin tope.
const MONTHLY_CAPS: Record<AccountPlan, number | null> = {
  FREE: 10,
  CONSULTORIO: 150,
  CLINICA: 600,
  RED: null,
};

export const monthlyCapOf = (plan: AccountPlan): number | null =>
  MONTHLY_CAPS[plan];
