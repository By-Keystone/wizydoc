# Plan: recuperar la contraseña con el backend serverless

- **Contrato:** `backend-infra/docs/spec/password-reset/spec.md` (#242).
- Todo va detrás de `BACKEND=serverless`. Sin él, las dos pantallas siguen con
  Better Auth.
- **Paridad:** «¿Olvidaste tu contraseña?» y «Crea tu contraseña nueva» se ven
  y se comportan como hoy. Sin mockup: las pantallas no cambian.

## Hoy

- **[código]** `forgot-password-form.tsx` llama desde el navegador a
  `authClient.requestPasswordReset`:
  - si sale bien, muestra «Revisa tu correo»;
  - un 429, «Hiciste varios pedidos seguidos. Espera 10 minutos…»;
  - otro error, el mensaje genérico.
- **[código]** `reset-password-form.tsx` lee el token del fragmento y valida
  su forma con `TOKEN_SHAPE` (`[A-Za-z0-9]{16,128}`, el de Better Auth). Luego
  llama a `authClient.resetPassword`:
  - si sale bien, va a `/login?reset=ok`;
  - `INVALID_TOKEN`, la pantalla de enlace vencido;
  - un 429, «Hiciste varios intentos seguidos…»;
  - otro error, el mensaje genérico.
- **[código]** El token de backend-infra tiene otra forma: `<ULID>.<43
  caracteres base64url>`. Hoy `TOKEN_SHAPE` lo rechazaría y mostraría «enlace
  vencido» sin preguntar al backend.

## Decisiones

**D-1. Dos server actions en `src/lib/actions/session/password-reset.action.ts`:**
`requestPasswordResetAction` y `resetPasswordAction`, en un solo archivo porque
comparten la validación y los códigos.
- Llaman a backend-infra con `sessionApi` (`POST /api/auth/password-reset` y
  `.../confirm`), sin sesión. La IP del navegador llega en `x-real-ip`, como en
  el registro.
- Devuelven sólo qué pasó (`sent`, `too-many`, `invalid-token`,
  `invalid-password` con su mensaje, `failed` con su mensaje). Nunca el token.

**D-2. Las páginas eligen.** Las dos `page.tsx` pasan al formulario la action
cuando `isServerlessBackend()`. Sin ella, el formulario sigue con Better Auth.

**D-3. `TOKEN_SHAPE` acepta las dos formas:** la de Better Auth y la de
backend-infra. Un token que no tiene ninguna de las dos sigue mostrando la
pantalla de enlace vencido sin llamar al backend.

**D-4. Cada respuesta, a su lugar:**

| Respuesta de backend-infra | Qué ve la persona |
| --- | --- |
| 202 del pedido | «Revisa tu correo», como hoy. |
| 429 del pedido | «Hiciste varios pedidos seguidos. Espera 10 minutos y vuelve a intentarlo.» |
| 204 de la confirmación | Va a `/login?reset=ok`, como hoy. |
| 400 `INVALID_TOKEN` | La pantalla de enlace vencido, como hoy. |
| 400 sin código | El mensaje del backend bajo «Contraseña nueva». |
| 429 de la confirmación | «Hiciste varios intentos seguidos. Espera un minuto y vuelve a intentarlo.» |
| 500 | El mensaje del backend: dice si la contraseña cambió y qué hacer. |

**D-5. El falso backend responde las dos rutas.** Guarda el último token por
correo y cambia la contraseña con la que inicia sesión, para probar el ciclo
completo. Para leer el enlace, las pruebas piden el token a `/__requests`, como
el código del registro.

## Fuera de alcance

- El correo de «invitación pendiente»: con las invitaciones.
- Probar con Cognito y SES de verdad: staging.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-5 y sus e2e. | e2e de `serverless` contra el falso backend. `typecheck` y `check`. | ~150 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] Pedir el enlace con un correo muestra «Revisa tu correo», tenga o no
  cuenta.
- [e2e] Con el enlace, crear la contraseña nueva lleva a `/login?reset=ok`, y
  después se entra con la nueva y no con la anterior.
- [e2e] Un enlace usado o inventado muestra la pantalla de enlace vencido.
- El cuarto pedido en 10 minutos muestra «Hiciste varios pedidos seguidos…».
- Un token sin la forma de ninguno de los dos muestra la pantalla de enlace
  vencido sin llamar al backend.
- Sin `serverless`, las dos pantallas siguen con Better Auth.
