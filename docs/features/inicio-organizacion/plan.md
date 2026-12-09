# Plan: Inicio de la organización con el backend nuevo

- **Sigue a** `docs/features/panel-guard/plan.md`: con `BACKEND=serverless`
  el panel de la organización ya carga su menú lateral, pero Inicio muestra su
  error porque consulta el api viejo.
- **Contrato:** `GET /api/organizations/{resourceId}/summary`
  (`backend-infra/docs/spec/organization-summary/spec.md`, #208 y #209).
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: la pantalla no cambia.

## Hoy

- **[código]** `organization/[resourceId]/dashboard/page.tsx`:
  - pide la membership al api viejo
    (`getMembershipForResource`) para saber si la persona es `ADMIN`;
  - si lo es, pinta `OrganizationStats`, que pide
    `/organization/{id}/metrics/clinic-count` y `.../doctor-count`.
- **[código]** El saludo (`Welcome`) sale del contexto que arma el layout: ya
  funciona con `serverless`.

## Decisiones

**D-1. La membership sale de la misma lectura que el guard.**
- Con `serverless`, la página usa `serverlessMembershipsApi.forResource`, la
  misma función que usa `loadWorkspace` en el layout.
- La lectura de la lista (`GET /api/users/me/memberships`) pasa a usar
  `cache` de React: el layout y la página la comparten en un mismo render, sin
  un segundo pedido.
- Si el guard dejó pasar, la membership existe. Si no aparece, la página
  lanza el error y lo muestra el `error.tsx` del segmento.

**D-2. Las tarjetas salen de `GET /api/organizations/{id}/summary`.**
- `serverlessOrganizationsApi.summary(id)` devuelve `{ clinicCount,
  doctorCount }`.
- `OrganizationStats` lo usa con `serverless`; sin él, sigue con las dos
  rutas del api viejo.
- **Cambia el número de «Médicos» con `serverless`:** cuenta personas, no un
  médico por cada sede donde atiende (decidido el 9 de diciembre de 2026 en la
  spec de backend). Con el api viejo sigue como hoy.
- Sólo el `ADMIN` ve las tarjetas, como hoy. La ruta además responde 403 a
  quien no lo es.

## Fuera de alcance

- Inicio de la sede.
- Cualquier otra pantalla del panel de la organización (Usuarios, Sedes,
  Especialidades, Pacientes).

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 y D-2. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~50 líneas |

### Archivos de la parte 2

- `platform/src/app/account/[accountId]/organization/[resourceId]/dashboard/page.tsx`.
- `platform/src/components/app/dashboard/organization/stats.tsx`.
- `platform/src/lib/api/memberships/serverless.ts` (`cache`) y
  `platform/src/lib/api/organizations/serverless.ts` (`summary`).
- Pruebas: la ruta en `e2e/support/fake-backend.mjs` y
  `e2e/serverless/organization-home.spec.ts` (nuevo).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] El dueño que terminó el onboarding sin guardar horario ve en Inicio
  de su organización «Sedes» en 1 y «Médicos» en 0.
- [e2e] Si guardó su horario en el onboarding, ve «Médicos» en 1.
- [e2e] Inicio muestra el saludo con el nombre de la organización.
- Sin `serverless`, Inicio de la organización sigue como hoy.
