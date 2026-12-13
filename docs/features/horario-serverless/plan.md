# Plan: la página de horario de la sede con el backend nuevo

- **Por qué ahora:** es el paso 2 de la guía de primeros pasos de Inicio de la
  sede («Define tu horario de atención»). Va antes que la guía, para que su
  botón no lleve a una página con error (decidido por el humano el 13 de
  diciembre de 2026). Después vienen las especialidades y la guía.
- **Contrato:** `GET` y `PUT /api/clinics/{resourceId}/doctors/me/schedule`
  (`backend-infra/docs/spec/onboarding-by-subdomain/spec.md`), que ya usa el
  paso de horario del onboarding con `serverless`.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: la pantalla no cambia.

## Hoy

- **[código]** `clinic/[clinicId]/profile/availability/page.tsx` («Mi
  Disponibilidad») lee el horario del api viejo
  (`GET /clinic/{id}/availability`) y lo pinta con `AvailabilityEditor`.
- **[código]** «Guardar disponibilidad» llama a `saveAvailability`, que exige
  la sesión de Better Auth y hace `PUT /clinic/{id}/availability`. El api viejo
  acepta un horario vacío: quita todo el horario y el médico deja de aparecer
  en el link.
- **[código]** Con `serverless`, la página muestra su error. El enlace del menú
  de configuración ya aparece para quien atiende: el guard arma
  `doctorProfileId` con el usuario.
- **[código]** `scheduleApi` (`src/lib/api/schedule`) ya lee y guarda el
  horario en backend-infra, para el onboarding.

## Decisiones

**D-1. El horario sale de `scheduleApi.getMine`.**
- Con `serverless`, la página lo lee con el id de la sede decodificado, como
  Inicio. `null` (todavía no lo guardó) se pinta como un horario vacío.
- Si quien entra no atiende en la sede, el backend responde 403 y la página
  muestra su error, como hoy con el api viejo.

**D-2. Guardar usa `scheduleApi.saveMine`.**
- `saveAvailability`, con `serverless`, revisa el horario con la misma regla
  que el formulario (`validateSchedule`) y lo guarda.
- Sin sesión (401), responde `auth-expired`: el editor ya lleva al login.
- Los mensajes de 400, 403 y 404 del backend se muestran tal cual; otro error,
  «No pudimos guardar tu horario. Intenta de nuevo.».

**D-3. Con `serverless`, no se puede quitar todo el horario.**
- backend-infra exige de 1 a 70 bloques y no tiene cómo borrar un horario.
- Guardar el horario vacío muestra «Agrega al menos un horario.» sin llamar al
  backend.
- **Cambia respecto de hoy:** el api viejo lo permite, y el médico desaparece
  del link. Decidido por el humano el 13 de diciembre de 2026: con el backend
  nuevo no se vacía un horario; cómo dejar de recibir reservas se decide
  después.

## Fuera de alcance

- Vaciar el horario o dejar de recibir reservas en backend-infra.
- Las especialidades del médico y la guía de primeros pasos.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-3. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~60 líneas |

### Archivos de la parte 2

- `platform/src/app/account/[accountId]/clinic/[clinicId]/profile/availability/page.tsx`.
- `platform/src/lib/actions/availability/save-availability.action.ts`.
- Pruebas: `e2e/serverless/schedule-page.spec.ts` (nuevo). El falso backend ya
  tiene las dos rutas.

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Quien guardó su horario en el onboarding lo ve en «Mi Disponibilidad».
- [e2e] Quien no lo guardó ve el horario vacío, agrega un rango, guarda y ve
  «Disponibilidad guardada correctamente»; al volver a la página, el rango
  sigue ahí.
- [e2e] Guardar un horario vacío muestra «Agrega al menos un horario.» y no
  llama al backend.
- Sin sesión, guardar lleva al login.
- Sin `serverless`, la página sigue como hoy.
