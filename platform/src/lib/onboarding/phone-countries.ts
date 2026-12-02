// Los países que acepta el backend para el celular
// (backend-infra/docs/spec/phone-south-america/spec.md): Perú primero y los
// demás por nombre. Sin `libphonenumber-js`, para que el navegador no la cargue.
export const SOUTH_AMERICA_COUNTRIES = [
  "PE",
  "AR",
  "BO",
  "BR",
  "CL",
  "CO",
  "EC",
  "PY",
  "UY",
  "VE",
] as const;

export const DEFAULT_PHONE_COUNTRY_CODE = "+51";
