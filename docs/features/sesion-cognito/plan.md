# Plan: la sesión de Cognito en platform

- **Ticket:** WIZ-78 «Sign-in and session with Cognito», la parte de platform.
  Subticket de WIZ-71 (migrar los endpoints de autenticación).
- **Contratos (ya en `main`):**
  - `backend-infra/docs/spec/sign-in/spec.md`: `POST /api/auth/sign-in`,
    `/token/refresh` y `/sign-out`.
  - `backend-infra/docs/spec/session/spec.md`: el autorizador y `GET /api/me`.
  - `backend-infra/docs/spec/onboarding-by-subdomain/spec.md`: el paso del
    onboarding calculado (`onboardingStep`).
- **Sigue a** `docs/features/registro-con-codigo/plan.md` (WIZ-76), que guarda
  la sesión en tres cookies que nadie lee todavía (su D-6).
- **Antes de** la UI del onboarding por pasos
  (`docs/features/onboarding-por-pasos/prd.md`), que necesita esta sesión.
- Rama `wiz-78-platform-sesion-cognito`, desde `origin/main`.

Las afirmaciones llevan su fuente: **[código]** es lo que hay hoy en `main`,
**[spec]** es uno de los contratos de arriba.

## Objetivo

Que, con `BACKEND=serverless`, platform reconozca la sesión de Cognito: quien
se registra llega a `/onboarding` y se queda ahí, la sesión se renueva sola
cada 15 minutos, y se puede iniciar sesión contra `backend-infra`.

Con `BACKEND` distinto de `serverless` no cambia nada: todo sigue con Better
Auth y el api.

## Hoy

- **[código] Sólo el registro usa `backend-infra`.** `lib/api/sign-up/index.ts`
  llama a `BACKEND_API_URL` con `x-api-key`. Al confirmar, guarda los tokens con
  `saveCognitoSession` y redirige a `/onboarding`.
- **[código] Todo lo demás lee la sesión de Better Auth:**
  - `middleware.ts` manda a `/login` si falta la cookie de Better Auth
    (`getSessionCookie`);
  - `lib/auth/me.ts` (`getMe`) llama a `${API_URL}/user/me` reenviando la
    cookie;
  - `(auth)/login/page.tsx` usa `getSession`, y `login-form.tsx` y
    `lib/auth/sign-out.ts`, `authClient`.
- **Resultado:** con `serverless`, quien termina el registro rebota a `/login`,
  y ahí el formulario no lo reconoce.
- **[código]** `saveCognitoSession` da al refresh token 30 días. **[spec]** El
  app client lo emite por 15 días, sin rotación, y los ID tokens por 15 minutos
  (`expiresIn` 900).

## Contrato que usa platform

| Endpoint | Cabeceras | Respuestas que importan |
| --- | --- | --- |
| `GET /api/me` | `x-api-key`, `Authorization: <ID token>` | 200 `{ id, email, givenName, familyName, phone, treatment, accountId, isAccountOwner, onboardingStep }`; 401 sin token, vencido o sin usuario. |
| `POST /api/auth/token/refresh` | `x-api-key` | 200 `{ idToken, accessToken, expiresIn }` (sin refresh token: el mismo sigue sirviendo); 401 si venció o se revocó. |
| `POST /api/auth/sign-in` | `x-api-key` | 200 `{ idToken, accessToken, refreshToken, expiresIn }`; 401 «Correo o contraseña incorrectos.» |
| `POST /api/auth/sign-out` | `x-api-key` | 204 (también si el token ya no servía); 500 si Cognito falla. |

- **[spec]** `Authorization` lleva el token solo, **sin `Bearer`**.
- **[spec]** `onboardingStep` es `PERSONAL_DATA`, `PLAN`, `CLINIC`, `SCHEDULE` o
  `COMPLETED`. Los datos personales son `null` hasta el paso 1.
- **[spec]** Justo después de crear la cuenta, `GET /api/me` puede responder
  401 porque el índice `GSI2` va atrasado. Se reintenta una vez.

## Decisiones

**D-1. Un solo cliente para `backend-infra`.** `lib/api/backend/fetch.ts`
(nuevo) arma todo pedido a `BACKEND_API_URL`: `x-api-key`, las cabeceras
`x-real-ip` y `user-agent` reenviadas y, si se pide, `Authorization` con el ID
token de la cookie. El registro pasa a usarlo, en vez de su propio `post`. Así
la clave, la URL y el formato del token viven en un lugar.

**D-2. La renovación la hace el middleware.**
- La cookie del ID token vence 60 segundos antes que el token (`maxAge` de
  `expiresIn - 60`). Si falta esa cookie y está la del refresh token, el
  middleware llama a `/api/auth/token/refresh`:
  - **200:** escribe las cookies del ID token y del access token en la
    respuesta y también en el pedido en curso, para que las páginas de esa
    misma navegación ya lean el token nuevo;
  - **401:** borra las tres cookies y manda a `/login?callbackUrl=…`;
  - **cualquier otro fallo** (5xx, sin red): manda a `/login` sin borrar el
    refresh token, para que la siguiente navegación lo intente de nuevo.
- Sin ninguna de las dos cookies, manda a `/login?callbackUrl=…`, como hoy.
- **En `/login` también renueva,** aunque sea pública: con un refresh token
  vigente la sesión sigue, y sin renovar la página mostraría el formulario a
  quien ya inició sesión. Si la renovación responde 401, borra las cookies y
  deja ver el formulario.
- **Por qué en el middleware:** los Server Components no pueden escribir
  cookies, y el middleware corre antes de cada página y de cada server action.
  El margen de 60 segundos hace que un token casi vencido no llegue al backend.
- El middleware no valida el token: es un chequeo optimista, como hoy con
  Better Auth. Lo valida el autorizador del gateway.
- Con `serverless`, el middleware ya no mira la cookie de Better Auth: el
  switch `BACKEND` es uno solo (D-2 de registro-con-codigo).

**D-3. `getMe()` lee `GET /api/me` con `serverless`.**
- Mapea la respuesta al `Me` de hoy, para no tocar a sus consumidores:
  `name ← givenName ?? ""`, `lastName ← familyName ?? ""`,
  `onboardingCompleted ← onboardingStep === "COMPLETED"`, `confirmed ← true`
  (Cognito sólo entrega tokens a cuentas confirmadas) y `role ← "USER"` (el
  backend nuevo no tiene rol global; nadie lee `me.role` hoy).
- `Me` gana `onboardingStep: OnboardingStep | null`: `null` con el api, el paso
  con `serverless`. Es lo que leerá la UI del onboarding por pasos.
- 401 → un reintento tras 250 ms (por `GSI2`) y, si sigue, `null`. Cualquier otro fallo →
  `null`, como hoy.

**D-4. Con `serverless`, `/onboarding` decide con `onboardingStep`.**
- `getOnboardingMode()`: si el paso no es `COMPLETED`, `"new-account"`. Si es
  `COMPLETED`, `null` **sin** llamar a `GET /user/me/memberships` del api, que
  no conoce a este usuario.
- Con `COMPLETED`, el layout redirige al panel como hoy. **El panel todavía no
  funciona con `serverless`:** es el orden de la migración (prerrequisito 8 del
  PRD del onboarding), no de este plan.
- El formulario de primer-uso que se ve en `/onboarding` tampoco funciona con
  `serverless` (llama a `POST /account` del api). Lo reemplaza la UI del
  onboarding por pasos. Esta parte sólo garantiza que se llega y se queda.

**D-5. El login con `serverless` usa una server action, como el registro.**
- `lib/actions/session/sign-in.action.ts` (nuevo) llama a `/api/auth/sign-in`,
  guarda los tokens con `saveCognitoSession` y redirige al `callbackUrl` o a
  `/`. `/` ya lleva al onboarding o al panel según el paso, así que el login no
  vuelve a pedir `GET /api/me`.
- `login-form.tsx` usa esa action con `serverless` y `authClient` sin él.
- **Los mensajes son los del login de hoy,** para que diga lo mismo con los dos
  backends: 401 → «El correo o la contraseña no son correctos.», 429 → el de
  varios intentos seguidos, cualquier otro fallo → el genérico. La action
  devuelve el motivo y el formulario elige el texto.
- `(auth)/login/page.tsx`, con `serverless`, decide si ya hay sesión con
  `getMe()` en vez de `getSession()`.
- **Por qué server action y no `authClient` desde el navegador:** la clave de
  API no puede salir al navegador, y las cookies son `httpOnly`.

**D-6. Cerrar sesión queda para la UI del onboarding.**
- Con `serverless`, «Cerrar sesión» sólo está en el menú del panel, que todavía
  no funciona con el backend nuevo: hoy no hay dónde pulsarlo.
- Hacerlo ahora obligaba a que el menú del panel supiera qué backend usa, o a
  pasar cada cierre de sesión con Better Auth por una server action, que el
  middleware puede redirigir. La UI del onboarding tendrá su propio botón con
  `serverless` y llamará a `POST /api/auth/sign-out`, con su e2e.

**D-7. El refresh token dura 15 días.** `REFRESH_TOKEN_LIFETIME_DAYS` pasa de
30 a 15, la vigencia del app client [spec]. La spec del inicio de sesión lo
dejó señalado.

**D-8. Pruebas e2e contra el falso backend.** `e2e/support/fake-backend.mjs`
suma `GET /api/me`, `/api/auth/token/refresh` y `/sign-in`, con
tokens falsos que reconoce. Las pruebas van en `e2e/serverless/`, como las del
registro. Las de `serverless` existentes que aceptan llegar a `/onboarding` **o**
a `/login` pasan a exigir `/onboarding`.

## Fuera de alcance

- La UI del onboarding por pasos y sus endpoints (otro plan).
- El panel, «Mi perfil», el booking y demás rutas con `serverless`.
- Recuperar y cambiar la contraseña: `backend-infra` no tiene esos endpoints.
- Las invitaciones con Cognito.
- Pasar producción a `serverless`.

## Riesgos aceptados

- **Un ID token revocado sirve hasta 15 minutos** [spec].
- **Con `serverless` no hay cómo cerrar sesión** hasta la UI del onboarding
  (D-6). Producción sale de golpe con todo, así que no llega a nadie así.
- **Un pedido al backend por navegación** (`GET /api/me`), más uno de
  renovación cada 15 minutos.

## Partes

Cada parte se mergea sola sin romper `main`. Tamaños de código de producción,
sin pruebas ni docs.

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | **La sesión:** D-1, D-2, D-3, D-4 y D-7. | e2e de `serverless`: registrarse y quedarse en `/onboarding`; renovación al faltar el ID token; 401 de la renovación lleva a `/login`. `typecheck` y `check`. | ~200 líneas |
| 3 | **Iniciar sesión:** D-5. | e2e de `serverless`: login a `/onboarding` sin error falso, credenciales malas, `/login` con sesión y con sólo el refresh token. | ~130 líneas |

### Archivos de la parte 2

- `platform/src/lib/api/backend/fetch.ts` (nuevo).
- `platform/src/lib/api/sign-up/index.ts`: usa el cliente común.
- `platform/src/lib/api/me/` (nuevo): `GET /api/me` y su esquema Zod.
- `platform/src/lib/auth/me.ts`: rama `serverless`, `onboardingStep`.
- `platform/src/lib/auth/onboarding-mode.ts`: D-4.
- `platform/src/lib/api/backend/tokens.ts` (nuevo): los esquemas de los tokens
  y el tipo `CognitoTokens`.
- `platform/src/lib/auth/session-cookies.ts` (nuevo): escribir y borrar las
  cookies, con D-7 y el margen de 60 s. Y `session-renewal.ts` (nuevo): la
  renovación. Van aparte de `cognito-session.ts` porque el middleware no puede
  importar `server-only` ni `next/headers`.
- `platform/src/lib/auth/cognito-session.ts`: usa `session-cookies.ts`.
- `platform/src/lib/backend.ts`: sin `server-only`, por la misma razón.
- `platform/src/middleware.ts`: D-2.
- Pruebas: `e2e/support/fake-backend.mjs` y `e2e/serverless/session.spec.ts`
  (nuevo); ajuste de `sign-up-password.spec.ts`.

### Archivos de la parte 3

- `platform/src/lib/api/session/` (nuevo): el inicio de sesión.
- `platform/src/lib/actions/session/sign-in.action.ts` (nuevo).
- `platform/src/app/(auth)/login/login-form.tsx` y `page.tsx`.
- Pruebas: `e2e/support/fake-backend.mjs`, `e2e/support/serverless-sign-up.ts`
  y `e2e/serverless/sign-in.spec.ts` (nuevos).

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Quien termina el registro llega a `/onboarding` y se queda ahí.
- [e2e] Con la cookie del ID token vencida y un refresh token vigente, la
  siguiente navegación renueva la sesión sin pedir la contraseña.
- [e2e] Con un refresh token vencido o revocado, la siguiente navegación lleva a
  `/login` y borra las cookies de la sesión.
- [e2e] Sin sesión, una ruta privada lleva a `/login` con su `callbackUrl`.
- Ningún pedido a `backend-infra` sale del navegador: la clave y los tokens sólo
  viajan desde el servidor de platform.
- `Authorization` lleva el ID token sin `Bearer`.
- [e2e] Iniciar sesión con datos correctos lleva a `/onboarding` si el paso no es
  `COMPLETED`.
- [e2e] Con datos incorrectos muestra «El correo o la contraseña no son
  correctos.» y no deja cookies.
- [e2e] Con la sesión iniciada, `/login` no muestra el formulario, también si
  sólo queda el refresh token.
- [e2e] Un login correcto no muestra ningún error mientras navega.
- Con `BACKEND` distinto de `serverless`, el login, la sesión y el onboarding
  siguen como hoy (la suite e2e de siempre pasa).
