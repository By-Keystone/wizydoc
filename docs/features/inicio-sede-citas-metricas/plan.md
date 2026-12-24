# Plan: las citas de hoy y las métricas de Inicio con el backend serverless

- Continúa [inicio-sede-uso-mes](../inicio-sede-uso-mes/plan.md), D-4: las
  métricas y las citas de hoy quedaron sin mostrarse con `serverless` hasta
  tener backend. Ya lo tienen (`backend-infra/docs/spec/clinic-today`, #236).
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- **Paridad:** Inicio se ve y se comporta igual que con el api de Railway. Sin
  mockup: la pantalla no cambia.

## Hoy

- **[código]** Con `serverless`, `dashboard/page.tsx` no pinta `ClinicStats`
  ni `TodayAppointments`.
- **[código]** Con el api viejo:
  - `ClinicStats` pide `clinicApi.getMetrics`. Con un 402 muestra la mejora de
    plan (`PlanFeatureNotice`), salvo que la tarjeta de uso ya la ofrezca.
    Cualquier otro error sube al `error.tsx` de la página.
  - `TodayAppointments` pide `clinicApi.getTodayAppointments`, sin `catch`.
- **[código]** Las respuestas de backend-infra tienen la misma forma que los
  tipos de platform (`ClinicMetrics` y `ClinicAppointment`).

## Decisiones

**D-1. Dos lecturas nuevas en `serverlessClinicsApi`:** `metrics(sede)` y
`todayAppointments(sede)`, con Zod, como `bookingUsage`. Usan el id de la sede
como lo guarda el backend (`segmentId`).

**D-2. Los componentes eligen de dónde leer, y nada más.** `ClinicStats` y
`TodayAppointments` piden a `serverlessClinicsApi` con `serverless`, y al api
viejo sin él. El 402 sigue siendo la mejora de plan (`isPlanFeatureError` mira
el código, no el backend). Los demás errores siguen subiendo como hoy.

**D-3. `dashboard/page.tsx` vuelve a pintar los dos bloques con `serverless`.**
Se quita la condición de D-4.

**D-4. El falso backend responde las dos rutas.**
- Las citas de hoy: dos citas de la sede del onboarding.
- Las métricas: 402 en Gratis, el plan de todas las cuentas del onboarding.
  Las cuentas con `clinica` en el correo las tienen, para probar los dos casos.

## Fuera de alcance

- Cambiar el estado de una cita desde Inicio, y «Mi día».
- Las métricas de la organización.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-4 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~100 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Inicio muestra «Citas de hoy» con las citas del backend: la hora, el
  paciente, la especialidad, la duración, el médico, el teléfono y el estado.
- [e2e] En Gratis, en lugar de las métricas, Inicio muestra la mejora de plan
  (o nada, si la tarjeta de uso ya la ofrece), como hoy.
- [e2e] En Clínica, un administrador ve las tarjetas «Citas de hoy», «Médicos» y
  «Usuarios».
- Sin citas, «No hay citas programadas para hoy.».
- Sin `serverless`, los dos bloques siguen leyendo del api viejo.
