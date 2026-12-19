# Plan: cambiar la contraseña desde «Mi perfil» con el backend serverless

- **Contrato:** `backend-infra/docs/spec/change-password/spec.md` (#230):
  `POST /api/users/me/password` con `{ currentPassword, newPassword }`.
- **Decidido por el humano el 19 de diciembre de 2026:** primero «Mi perfil»
  sin «Contraseña» (#229) y después la contraseña, en este plan.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.

## Hoy

- **[código]** Con `serverless`, «Mi perfil» no muestra «Contraseña»
  (`canChangePassword={!isServerlessBackend()}` en las tres páginas de
  «Mi perfil»).
- **[código]** `PasswordCard` llama a Better Auth desde el navegador
  (`authClient.changePassword`, con `revokeOtherSessions`).
- **[código]** La sesión de `serverless` vive en tres cookies `httpOnly`
  (`session_id_token`, `session_access_token` y `session_refresh_token`), que
  sólo escribe el servidor (`writeTokenCookies` y `writeRefreshTokenCookie`).
- **[código]** backend-infra cierra todas las sesiones al cambiar la contraseña
  y responde con una sesión nueva. Si platform no guarda esa sesión, el
  refresh token de este dispositivo también queda revocado, y la persona sale
  de su cuenta en cuanto vence el ID token (15 minutos).

## Decisiones

**D-1. «Contraseña» se muestra con `serverless`.** La misma tarjeta, con los
mismos campos y textos. Sin mockup: la pantalla no cambia.

**D-2. El cambio pasa por una server action.**
- `change-password.action.ts` llama a `POST /api/users/me/password` con la
  sesión (`backendFetch`), y con el 200 reemplaza las tres cookies por la
  sesión nueva. Así este dispositivo sigue con su sesión y los demás quedan
  fuera.
- Los tokens nunca llegan al navegador: la action sólo devuelve si salió bien
  y, si no, qué mensaje mostrar y dónde.
- `PasswordCard` recibe la action por props y la usa en lugar de Better Auth.
  Sin `serverless`, sigue con Better Auth como hoy.

**D-3. Cada respuesta del backend, a su lugar en la tarjeta.**

| Respuesta | Qué ve la persona |
| --- | --- |
| 200 | Se cierra el formulario y sale el aviso de hoy: «Cambiaste tu contraseña. Cerramos tu sesión en tus otros dispositivos.» |
| 400 `WRONG_CURRENT_PASSWORD` | «La contraseña actual no es correcta.» bajo «Contraseña actual». |
| 400 sin código | El mensaje del backend bajo «Contraseña nueva» (las reglas del registro). |
| 401 | Al login, como hoy. |
| 429 | El aviso de hoy: «Hiciste varios intentos seguidos…». |
| 500 | El mensaje del backend en un aviso. |

- **El 500 no se distingue:** el backend usa el mismo código para «no
  cambiamos tu contraseña» y para «la cambiamos, pero inicia sesión de nuevo»,
  sin un `code`. platform muestra el mensaje tal cual, que ya dice qué hacer, y
  no cierra la sesión por su cuenta: si las sesiones sí se cerraron, el
  middleware no podrá renovar el ID token y llevará al login.
- La validación del navegador sigue igual (contraseña actual obligatoria, la
  nueva de 8 a 128 caracteres): evita un viaje al backend en los errores más
  comunes.

## Fuera de alcance

- Distinguir los dos 500 con un `code`: necesita una spec nueva de
  backend-infra.
- «¿Olvidaste tu contraseña?» con `serverless`.
- Probar el cambio contra Cognito real: queda pendiente en staging (ver el
  plan de backend-infra), antes de activar `serverless` en producción.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1 a D-3, la ruta en el falso backend y sus e2e. | e2e de `serverless` contra el falso backend. | ~120 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] «Mi perfil» muestra «Contraseña».
- [e2e] Con la contraseña actual correcta y una nueva válida, sale «Cambiaste
  tu contraseña…», la sesión de este dispositivo sigue abierta (al recargar
  «Mi perfil» carga) y el backend recibió las dos contraseñas.
- [e2e] Con la contraseña actual incorrecta, «La contraseña actual no es
  correcta.» aparece bajo «Contraseña actual» y el formulario sigue abierto.
- Una contraseña nueva que el backend rechaza muestra su mensaje bajo
  «Contraseña nueva».
- Un 429 o un 500 muestran su aviso y el formulario sigue abierto.
- Ninguna respuesta de la action incluye tokens.
- Sin `serverless`, «Contraseña» sigue con Better Auth como hoy.
