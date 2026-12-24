# Plan: la guía de primeros pasos de Inicio con el backend serverless

- Continúa [inicio-sede-uso-mes](../inicio-sede-uso-mes/plan.md), D-4: la guía
  quedó fuera porque backend-infra no leía las especialidades del médico en la
  sede. Ya las lee (`GET /api/clinics/{resourceId}/doctors/me/specialties`,
  #226), y el horario también (#224).
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: la guía ya existe (`FirstSteps`) y no cambia. Sólo cambia de
  dónde lee sus datos.
- Sin cambios en backend-infra.

## Hoy

- **[código]** En `clinic/[clinicId]/dashboard/page.tsx`, quien atiende en la
  sede y todavía no aparece en el link ve la guía, con dos pasos:
  - la especialidad, que lleva a «Mi perfil» › «Dónde atiendes»;
  - el horario, que lleva a «Mi disponibilidad».
- **[código]** Con `serverless`, en lugar de la guía se ve sólo «Copiar link de
  reservas» (`CopyLinkOnly`), y la persona no sabe qué le falta para aparecer.
- **[código]** `loadFirstSteps` lee del api viejo: `usersApi.getMyProfile()`
  (especialidades y si las puede cambiar) y
  `availabilityApi.getMyAvailability()` (horario).
- **[código]** Los dos destinos de la guía ya funcionan con `serverless`:
  «Mi disponibilidad» (#225) y «Dónde atiendes» en «Mi perfil» (#229).

## Decisiones

**D-1. Con `serverless`, la guía lee de backend-infra.** `loadFirstSteps` pide
en paralelo:
- `serverlessSpecialtiesApi.mine(sede)`, que da las especialidades del médico
  en la sede (paso 1 listo si hay al menos una) y si las puede cambiar (si no,
  el paso no lleva botón, como hoy);
- `scheduleApi.getMine(sede)`, que da el horario (paso 2 listo si existe y
  tiene al menos un bloque; `null` es que todavía no lo guardó).

Se usa el id de la sede como lo guarda el backend (`segmentId`), como el resto
de la página.

**D-2. Si alguna de las dos lecturas falla, el respaldo de hoy.** Se registra
el fallo (sin datos de la persona) y se ve `CopyLinkOnly`, igual que con el api
viejo. No se muestra una guía a medias que diga «Pendiente» en un paso que
quizá está listo.

**D-3. El falso backend lista al médico como backend-infra.** Hoy lo lista con
sólo el horario; backend-infra pide especialidad y horario. Pasa a pedir los
dos, para que las pruebas digan lo mismo que la realidad.

## Fuera de alcance

- Las citas de hoy y las métricas con `serverless` (bloques 3 y 4).
- Editar el contacto de la sede para pacientes.
- El límite de 100 caracteres que el formulario de «Tu consultorio» todavía
  aplica a la especialidad (inofensivo, porque el selector sólo manda nombres de
  la lista): limpieza aparte.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-3 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~60 líneas |

### Archivos de la parte 2

- `platform/src/app/account/[accountId]/clinic/[clinicId]/dashboard/page.tsx`.
- `platform/e2e/support/fake-backend.mjs` (D-3).
- `platform/e2e/serverless/clinic-home.spec.ts`.

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] El dueño que terminó el onboarding sin guardar su horario ve en Inicio
  la guía: la especialidad «Listo» y el horario «Pendiente», con su botón a
  «Mi disponibilidad».
- [e2e] Después de guardar su horario, la guía ya no se ve y aparece «Copiar
  link de reservas».
- Un médico sin especialidad en la sede ve ese paso «Pendiente»: con botón a
  «Mi perfil» si puede cambiarlas, y sin botón si no.
- Si falla leer las especialidades o el horario, se ve sólo «Copiar link de
  reservas», como hoy.
- Sin `serverless`, la guía sigue leyendo del api viejo.
