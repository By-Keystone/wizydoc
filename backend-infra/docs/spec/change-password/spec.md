# Cambiar la contraseña desde «Mi perfil»

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»).
- **Reemplaza en backend-infra** a `authClient.changePassword` de Better Auth,
  que usa la tarjeta «Contraseña» de «Mi perfil» con `revokeOtherSessions`.
- **Sigue a** `docs/spec/sign-in/spec.md` (los tokens, el bloqueo de Cognito y
  cerrar la sesión) y a `docs/spec/sign-up/spec.md` (las reglas de la
  contraseña).
- **Pedido por el humano el 19 de diciembre de 2026:** que con el backend
  nuevo se pueda cambiar la contraseña en «Mi perfil», que hoy se oculta con
  `serverless` (`docs/features/especialidades-serverless/plan.md`, D-2).

## Qué cambia

| Hoy (Better Auth) | Con esta spec (backend-infra y Cognito) |
|---|---|
| Comprueba la contraseña actual, guarda la nueva y cierra la sesión en los otros dispositivos. La de este dispositivo sigue. | Igual. |
| Cerrar las otras sesiones las corta al instante. | Las otras sesiones ya no se renuevan, pero un ID token ya emitido sirve hasta que vence: como mucho 15 minutos, como al cerrar sesión. |
| La nueva: de 8 a 128 caracteres. | Las reglas del registro: de 8 a 256 caracteres, sin espacios al principio ni al final y sin saltos de línea. |
| 429 con muchos intentos seguidos. | El bloqueo de Cognito a la cuenta después de 5 contraseñas actuales incorrectas seguidas. |

## `POST /api/users/me/password`

Ruta privada: exige la sesión y el onboarding terminado. El usuario es el de la
sesión; el cuerpo no trae ningún id.

| Campo | Regla | Mensaje si falla |
|---|---|---|
| `currentPassword` | Entre 1 y 256 caracteres. | Escribe tu contraseña actual. |
| `newPassword` | Las reglas del registro (`password.vo.ts`). | El de esa regla. |

**Qué hace, en orden:**

1. Comprueba la contraseña actual con Cognito, con el correo del usuario.
2. Guarda la nueva como definitiva.
3. Cierra todas las sesiones del usuario (`AdminUserGlobalSignOut`): ningún
   refresh token anterior se renueva más.
4. Inicia una sesión nueva con la contraseña nueva y la devuelve, para que
   platform reemplace los tokens de este dispositivo y la persona siga dentro.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se cambió la contraseña. | `{ "idToken", "accessToken", "refreshToken", "expiresIn" }`, como al iniciar sesión. |
| 400 | La entrada es inválida. | `{ "message": "<primer error>" }` |
| 400 | La contraseña actual no coincide. | `{ "message": "La contraseña actual no es correcta.", "code": "WRONG_CURRENT_PASSWORD" }` |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 429 | Cognito bloqueó la cuenta por intentos fallidos. | `{ "message": "Demasiados intentos. Intenta de nuevo en unos minutos." }` |
| 500 | Falla Cognito o DynamoDB antes de guardar la nueva: no cambió nada. | `{ "message": "No pudimos cambiar tu contraseña. Intenta de nuevo." }` |
| 500 | La nueva quedó guardada, pero falla cerrar las otras sesiones o abrir la nueva. | `{ "message": "Cambiamos tu contraseña, pero no pudimos cerrar tus otras sesiones. Inicia sesión de nuevo con tu contraseña nueva." }` |

- La contraseña actual incorrecta no cuenta como sesión vencida (no es 401):
  platform la muestra bajo su campo, gracias a `code`.
- Ninguna contraseña aparece en los logs ni en las respuestas.

## Fuera de alcance

- Recuperar la contraseña olvidada (sin sesión).
- Un límite por IP propio para esta ruta: la limitan la sesión, el usage plan
  del gateway y el bloqueo de Cognito.
- Mostrar «Contraseña» en «Mi perfil» con `serverless`: va en el plan de
  platform.

## Criterios de aceptación

- Con la contraseña actual correcta y una nueva válida, guarda la nueva, cierra
  las sesiones anteriores y responde 200 con tokens nuevos.
- Después, iniciar sesión funciona con la nueva y no con la anterior.
- Un refresh token emitido antes del cambio ya no renueva la sesión.
- Con la contraseña actual incorrecta responde 400 con
  `WRONG_CURRENT_PASSWORD` y no cambia nada.
- Una contraseña nueva que no cumple las reglas del registro responde 400 con
  su mensaje y no llama a Cognito.
- Sin contraseña actual responde 400 con «Escribe tu contraseña actual.».
- Con la cuenta bloqueada por Cognito responde 429 y no cambia nada.
- Si falla cerrar las otras sesiones después de guardar la nueva, responde 500
  con el mensaje que dice que la contraseña sí cambió.
- Ninguna contraseña aparece en los logs.
