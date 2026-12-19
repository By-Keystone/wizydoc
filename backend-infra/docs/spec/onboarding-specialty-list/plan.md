# Plan: el onboarding sólo acepta especialidades de la lista

Cómo se implementa [la spec](./spec.md).

- En `create-organization.usecase.ts`, `specialty` pasa de
  `trimmedTextSchema` a: texto recortado, no vacío («Elige tu especialidad.»)
  y de la lista con `specialtySchema` de `src/specialties.ts` («Elige tu
  especialidad de la lista.»). Es la misma lista que usan
  `GET /api/specialties` y «Dónde atiendes».
- Sin cambios en infraestructura, permisos, ítems ni índices: el pedido
  repetido se reconoce por el contenido ya validado, como hoy.
- Pruebas en `test/subdomains/organizations/create-organization.test.ts`, una
  por criterio de la spec. La de «Cardiología» ya usa un nombre de la lista.
