# Plan: «Elige dónde entrar» y cerrar sesión con el backend nuevo

- **Contrato:** `backend-infra/docs/spec/workspace-selection/spec.md`, ya en
  `main` y desplegado en staging (#203).
- **Sigue a** `docs/features/onboarding-por-pasos/plan.md` y
  `docs/features/sesion-cognito/plan.md`: con `BACKEND=serverless`, la sesión,
  el login y el onboarding ya usan `backend-infra`.
- **Alcance pedido por el humano el 3 de diciembre de 2026:** la selección de
  recursos completa y el cierre de sesión. El guard de las pantallas del panel
  y las pantallas en sí van en planes aparte.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.
- Sin mockup: la pantalla y el menú se ven igual que hoy; sólo cambia de dónde
  salen los datos.

## Hoy

- **[código]** `/account/[accountId]/select` (`(workspaces)/select/page.tsx`):
  - lee `GET /user/me/memberships` del api viejo
    (`userMembershipsApi.getUserMemberships`);
  - si la persona tiene una sola sede y no viene de «Cambiar de sede», entra
    directo a su Inicio;
  - muestra «Crear organización» a quien es `ADMIN` de alguna organización.
    El modal llama a `POST /organization` del api viejo
    (`create-organization.action.ts`), que además exige la sesión de Better
    Auth.
- **[código]** «Entrar» (`EnterLink`) sólo escribe las cookies de recurso con
  `setResource` y navega: no llama a ningún backend.
- **[código]** El encabezado (`TopNav`) y el menú de usuario (`UserMenu`) sacan
  nombre y correo de `getMe()`, que con `serverless` ya lee `GET /api/me`.
- **[código]** «Cerrar sesión» del menú llama a `signOutAndClearResource`, que
  cierra la sesión de Better Auth. Con `serverless` no cierra nada.
- **[código]** `signOutAction` (`lib/actions/session/sign-out.action.ts`) ya
  cierra la sesión de Cognito: lo usa el pie de cada paso del onboarding.

## Decisiones

**D-1. La lista sale de `GET /api/users/me/memberships`.**
- `lib/api/memberships/serverless.ts` (nuevo, aparte de `index.ts`, que es el
  del api viejo, como en organizaciones) llama a la ruta con `backendFetch` y
  valida la respuesta con Zod.
- Se traduce al tipo `Membership` que ya usan `MembershipsList` y la página,
  para no tocar la pantalla:

| `backend-infra` | `Membership` de platform |
| --- | --- |
| `organizations[].id`, `name` | `organization.resourceId`, `organization.name` |
| `organizations[].role` (o `null`) | `membership: { role }` (o `null`) |
| la cuenta de la sesión (`me.accountId`) | `accountId` |
| `clinics[].id`, `name`, `role`, `accessVia` | `clinics[].resourceId`, `name`, `role`, `accessVia` |

- `membership.membershipId` y `membership.joinedAt` pasan a ser opcionales en
  el tipo: el backend nuevo no los devuelve y la pantalla no los usa.
- `attends` y `address` no se usan todavía: los usará el guard.

**D-2. Lo demás de la página no cambia.**
- La entrada directa con una sola sede, `?cambiar` y la condición de «Crear
  organización» siguen igual. `getOnboardingMode()` ya no consulta el api viejo
  con `serverless` (D-4 de sesion-cognito).
- «Entrar» y «Administrar» siguen escribiendo las cookies y navegando. Las
  pantallas a las que llevan (Inicio de la sede y de la organización) todavía
  usan el api viejo: con `serverless` fallan hasta migrarlas.

**D-3. «Crear organización» llama a `POST /api/accounts/me/organizations`.**
- `createOrganizationAction`, con `serverless`, valida el nombre con las reglas
  del backend (recortado, obligatorio, hasta 100 caracteres, con sus mensajes)
  y llama a la ruta con `backendFetch`. Sin `serverless`, sigue como hoy.
- Respuestas:
  - **201:** `revalidatePath` de la página, el modal se cierra y la lista
    muestra la organización nueva («Organización creada», como hoy).
  - **409** «Ya tienes una organización con ese nombre.»: bajo el campo
    «Nombre», sin cerrar el modal.
  - **400:** el mensaje bajo el campo. **403** «Sólo un administrador puede
    crear organizaciones.»: como error del modal.
  - **401:** `auth-expired`, como hoy (el modal ya lo maneja).
  - **Otro:** «No pudimos crear la organización. Intenta de nuevo.».
- El modal y su formulario no cambian.

**D-4. «Cerrar sesión» del menú usa `signOutAction` con `serverless`.**
- `UserMenu` recibe `serverless` por props desde quien lo pinta (`TopNav` y
  `Sidebar`), que lo recibe de su layout de servidor con
  `isServerlessBackend()`. El cliente no puede leer `BACKEND`, que no lleva
  `NEXT_PUBLIC_`.
- Con `serverless`, el ítem es un botón de un `<form action={signOutAction}>`:
  revoca el refresh token, borra las cookies de la sesión y las de recurso y
  lleva a `/login`. Sin `serverless`, sigue `signOutAndClearResource`.
- **Por qué no se decide en el navegador:** la action anterior intentaba
  primero Cognito y caía a Better Auth si fallaba, y eso rompía el cierre de
  sesión con el api viejo (D-6 de sesion-cognito). Con el switch pasado por
  props, cada backend sigue su camino.
- `Sidebar` sólo se ve dentro del panel, que con `serverless` todavía no
  carga; se le pasa la prop igual para que funcione al migrarlo.

## Fuera de alcance

- El guard de las pantallas del panel (`loadWorkspace` y los layouts de sede y
  de organización) y las pantallas en sí: Inicio va después.
- «Mi perfil», al que lleva el menú: sigue en el api viejo.
- Crear o editar sedes.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-4. | e2e de `serverless` contra el falso backend, que suma las dos rutas. `typecheck` y `check`. | ~180 líneas |

### Archivos de la parte 2

- `platform/src/lib/api/memberships/serverless.ts` (nuevo) y `index.ts` (tipos
  opcionales).
- `platform/src/app/account/[accountId]/(workspaces)/select/page.tsx`.
- `platform/src/lib/actions/organization/create-organization.action.ts`.
- `platform/src/components/common/user-menu.tsx`, `top-nav.tsx` y `sidebar.tsx`,
  y los layouts que los pintan.
- Pruebas: `e2e/support/fake-backend.mjs` y
  `e2e/serverless/select-workspace.spec.ts` (nuevo).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Quien terminó el onboarding y tiene una sola sede entra directo a su
  Inicio al abrir «Elige dónde entrar».
- [e2e] Con `?cambiar`, ve su organización con «Tu rol: Administrador» y su
  sede, con «Entrar».
- [e2e] Un `ADMIN` crea una organización desde «Crear organización»: el modal
  se cierra y la organización aparece en la lista.
- [e2e] Con un nombre que ya existe, el modal muestra «Ya tienes una
  organización con ese nombre.» bajo el campo y no se cierra.
- [e2e] «Cerrar sesión» en el menú de usuario revoca el refresh token, borra
  las cookies de la sesión y lleva a `/login`.
- Sin `serverless`, «Elige dónde entrar», «Crear organización» y «Cerrar
  sesión» siguen como hoy.
