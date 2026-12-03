# Plan: el guard del panel con el backend nuevo

- **Sigue a** `docs/features/seleccion-recursos/plan.md`: con
  `BACKEND=serverless`, «Elige dónde entrar» ya usa `backend-infra`, pero
  «Entrar» y «Administrar» llevan a un panel que todavía consulta el api viejo.
- **Alcance pedido por el humano el 3 de diciembre de 2026:** sólo el guard.
  Inicio de la sede va en un plan aparte, con sus specs de backend: en
  `backend-infra` todavía no hay citas, booking ni uso del mes.
- **Contrato:** `GET /api/users/me/memberships`
  (`backend-infra/docs/spec/workspace-selection/spec.md`), que ya dice que la
  usa el guard. No hace falta ninguna ruta nueva.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: no cambia ninguna pantalla.

## Hoy

- **[código]** Los layouts de sede y de organización llaman a `loadWorkspace`
  (`lib/auth/load-workspace.ts`), que lee del api viejo:
  - `usersApi.getMe()` (`GET /user/me`), para el nombre y el correo del menú;
  - `getMembershipForResource(resourceId)`
    (`GET /user/me/resource/{id}/membership`), para el rol, el nombre del
    recurso y si la persona atiende en la sede (`doctorProfileId`).
- **[código]** Qué hace con la respuesta:
  - si el recurso es de otro tipo que el de la URL, redirige a la URL correcta;
  - con la sesión vencida, a `/login` con `callbackUrl`;
  - si no es miembro, a «Elige dónde entrar» con `?switch`.
- **[código]** El layout pasa `user` y `membership` a `AppProvider`. Los usan
  el menú lateral (`Sidebar`, que decide los enlaces por rol y por si atiende)
  y algunas pantallas de adentro.
- **[código]** Cada segmento tiene su `error.tsx`, que se pinta dentro del
  layout: si la pantalla de adentro falla, el menú lateral sigue visible.

## Decisiones

**D-1. Con `serverless`, `loadWorkspace` busca el recurso en la lista de
memberships.**
- Lee `getMe()`, que con `serverless` ya usa `GET /api/me`, y
  `serverlessMembershipsApi.list()` (de seleccion-recursos), en paralelo.
- Busca el `resourceId` de la URL entre las organizaciones con rol y entre las
  sedes. Una organización sin rol (la persona sólo es miembro de alguna de sus
  sedes) cuenta como «no es miembro», igual que en el api viejo.
- No suma una ruta de un solo recurso: la lista es una lectura por
  organización, y el médico independiente tiene una con una sede (riesgo
  aceptado en la spec de backend).

**D-2. La membership se traduce al `UserMembership` que ya usa el panel.**

| `backend-infra` | `UserMembership` |
| --- | --- |
| organización: `id`, `name`, `role` | `resourceId`, `resourceName`, `role`, `resourceType: "ORGANIZATION"` |
| sede: `id`, `name`, `role`, `accessVia` | `resourceId`, `resourceName`, `role`, `accessVia`, `resourceType: "CLINIC"` |
| la organización de la sede | `parentOrganization: { resourceId, name }` |
| `attends` | `doctorProfileId`: el id del usuario si atiende; si no, `null` |

- **`doctorProfileId` es el id del usuario:** en `backend-infra` no hay un
  perfil de médico aparte, el médico se identifica por su usuario (la ruta del
  horario es `doctors/me`). Así el menú lateral sigue decidiendo «atiende» con
  `doctorProfileId !== null`, sin tocarlo.
- `membershipId` pasa a ser opcional en `OrganizationMembership` (en
  `ClinicMembership` ya acepta `null`): el backend nuevo no lo devuelve y el
  panel no lo usa.

**D-3. Las mismas redirecciones que hoy, con las respuestas del backend
nuevo.**
- **Sin sesión** (`getMe()` en `null` o la lista responde 401): `/login` con
  `callbackUrl`, como hoy.
- **Onboarding sin terminar** (la lista responde 403 con `onboardingStep`):
  `/onboarding`.
- **No está en la lista:** «Elige dónde entrar» con `?switch`, en la cuenta de
  la sesión (`me.accountId`), no en la de la URL. La lista sólo trae recursos
  de la cuenta de la sesión, así que un recurso de otra cuenta tampoco aparece.
- **Recurso de otro tipo:** la URL del tipo correcto, como hoy.
- **Otro error:** se lanza, y lo muestra el `error.tsx` del segmento padre,
  como hoy.

**D-4. Lo de adentro del panel no cambia.**
- Inicio, Pacientes, Usuarios, «Mi perfil» y las demás pantallas siguen en el
  api viejo: con `serverless` muestran su `error.tsx`, con el menú lateral
  visible, hasta migrarlas.
- «Cerrar sesión» del menú lateral ya funciona con `serverless`
  (seleccion-recursos, D-4).

## Fuera de alcance

- Inicio de la sede y de la organización, y cualquier otra pantalla del panel.
- Las specs de backend de citas, booking y uso del mes.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-4. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~80 líneas |

### Archivos de la parte 2

- `platform/src/lib/auth/load-workspace.ts`.
- `platform/src/lib/api/memberships/serverless.ts` (traducir a
  `UserMembership`) y `types.ts` (`membershipId` opcional).
- Pruebas: `e2e/support/fake-backend.mjs` (que la lista responda 403 con
  onboarding sin terminar) y `e2e/serverless/panel-guard.spec.ts` (nuevo).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] «Entrar» en la sede lleva al panel de la sede: el menú lateral muestra
  el nombre de la sede y los enlaces de quien atiende, aunque Inicio muestre
  su error.
- [e2e] «Entrar» en la organización lleva al panel de la organización, con su
  menú lateral.
- [e2e] Una sede que no está en la lista de la persona lleva a «Elige dónde
  entrar» con `?switch`.
- [e2e] Abrir una sede con la URL de organización lleva a la URL de sede.
- [e2e] Sin sesión, abrir el panel lleva a `/login` con `callbackUrl`.
- [e2e] «Cerrar sesión» del menú lateral cierra la sesión y lleva a `/login`.
- Sin `serverless`, el panel sigue como hoy.
