# Recuperar la contraseña

- **Por qué:** con `BACKEND=serverless`, «¿Olvidaste tu contraseña?» y «Crea tu
  contraseña nueva» siguen en Better Auth. Quien olvida su contraseña no puede
  volver a entrar.
- **Decidido por el humano el 23 de diciembre de 2026:** se recupera con un
  enlace por correo, como hoy, y no con un código como el
  [registro](../sign-up-code/spec.md). Las pantallas de platform no cambian.
- **Paridad:** hace lo mismo que el api de Railway (Better Auth,
  `docs/features/forgot-password` en platform):
  - el enlace dura 1 hora y sirve una sola vez;
  - la respuesta es la misma exista o no la cuenta;
  - como mucho 3 pedidos cada 10 minutos por IP;
  - al guardar la contraseña nueva se cierran todas las sesiones.

## Qué cambia respecto de hoy

| Hoy (Better Auth) | Con esta spec |
|---|---|
| Mientras no vencen, sirven todos los enlaces pedidos. | Sirve sólo el último, como el código del registro: pedir otro invalida el anterior. |
| Sin límite por cuenta. | Como mucho un enlace por minuto por cuenta: un pedido antes de ese minuto responde el mismo 202, no manda otro correo y el enlace anterior sigue sirviendo. Así nadie llena la bandeja de otra persona rotando IPs ni le invalida cada enlace antes de que lo abra. |
| Se manda el correo sin esperar, para no revelar qué correos tienen cuenta. | Una Lambda no puede seguir trabajando después de responder: la respuesta tarda siempre al menos 1 segundo, exista o no la cuenta. |
| Sin contraseña e invitación pendiente, llega «invitación pendiente». | backend-infra todavía no tiene invitaciones: queda para cuando se migren. Todo usuario de backend-infra tiene contraseña. |
| Al guardar la contraseña nueva se confirma el correo. | No hace falta: en backend-infra la cuenta nace confirmada. |

## Rutas

Las dos son públicas (sin sesión) y exigen la clave de platform, como el
registro. La IP llega en `x-real-ip`.

### `POST /api/auth/password-reset`: pedir el enlace

| Campo | Regla | Mensaje si falla |
|---|---|---|
| `email` | La misma regla que el registro: se recorta y se pasa a minúsculas. | Correo inválido |

| Código | Cuándo | Cuerpo |
|---|---|---|
| 202 | La entrada es válida y no se superó el límite, exista o no la cuenta. | Vacío |
| 400 | La entrada es inválida, o el cuerpo no es un objeto JSON. | `{ "message": "<primer error>" }`, o «La solicitud no es válida.» |
| 429 | Más de 3 pedidos de esa IP en 10 minutos. | `{ "message": "Demasiados intentos. Intenta de nuevo en unos minutos." }` |
| 500 | Falla DynamoDB o el envío del correo. | `{ "message": "No pudimos enviarte el enlace. Intenta de nuevo." }` |

- Si el correo tiene cuenta, le llega el enlace
  `<FRONTEND_URL>/reset-password#token=<token>`. El token va en el fragmento,
  como hoy: el navegador no lo manda al servidor ni en el `Referer`.
- Si no tiene cuenta, no se manda nada, y la respuesta es la misma.
- El 202 tarda al menos 1 segundo en los dos casos, y el 500 también.

### `POST /api/auth/password-reset/confirm`: crear la contraseña nueva

| Campo | Regla | Mensaje si falla |
|---|---|---|
| `token` | El del enlace. | Ver la fila 400 de «enlace» |
| `newPassword` | Las reglas del registro (`password.vo.ts`). | El de la regla |

| Código | Cuándo | Cuerpo |
|---|---|---|
| 204 | Se guardó la contraseña y se cerraron todas las sesiones. | Vacío |
| 400 | La contraseña nueva no cumple las reglas. | `{ "message": "<el de la regla>" }` |
| 400 | El enlace no existe, venció, ya se usó o no es el último que se pidió. | `{ "message": "Este enlace ya no sirve.", "code": "INVALID_TOKEN" }` |
| 429 | Más de 5 intentos de esa IP en 1 minuto. | `{ "message": "Demasiados intentos. Intenta de nuevo en unos minutos." }` |
| 500 | Falla DynamoDB o Cognito antes de guardar la contraseña. | `{ "message": "No pudimos guardar tu contraseña. Pide otro enlace." }` |
| 500 | Se guardó la contraseña, pero cerrar las sesiones falló dos veces. | `{ "message": "Cambiamos tu contraseña, pero no pudimos cerrar tus otras sesiones. Inicia sesión de nuevo con tu contraseña nueva." }` |

- La contraseña nueva queda definitiva en Cognito y se cierran todas las
  sesiones, también la de un posible intruso. No se inicia sesión: platform
  lleva al login, como hoy.
- El enlace se gasta antes de guardar la contraseña, para que no sirva dos
  veces. Si después falla Cognito, la persona pide otro enlace.

## Datos

Ítems nuevos, todos de `users` y con vencimiento automático (`DeleteAfter`):

| Ítem | Clave | Qué guarda |
|---|---|---|
| El enlace pendiente | `PASSWORD_RESET#<userId>` | El hash del token, cuándo se pidió y su vencimiento. Uno por usuario: pedir otro lo reemplaza, pasado un minuto. |
| Los pedidos por IP | `PASSWORD_RESET_SEND_ATTEMPTS#<ip>` | Cuántos pedidos en la ventana de 10 minutos. |
| Los intentos por IP | `PASSWORD_RESET_ATTEMPTS#<ip>` | Cuántos intentos de guardar en la ventana de 1 minuto. |

- El token no se guarda: sólo su hash. Quien lea la tabla no puede usar un
  enlace pendiente.
- Los límites por IP usan el mismo mecanismo que el registro, con su propio
  prefijo: pedir el enlace no gasta los intentos del registro.

## Seguridad

- Ninguna respuesta dice si el correo tiene cuenta.
- El token, el enlace y la contraseña nunca van a los logs.
- El token tiene al menos 256 bits al azar. Sólo se compara su hash, y lo
  compara DynamoDB en la condición de la escritura.

## Criterios de aceptación

Pedir el enlace:
- Con un correo que tiene cuenta, le llega un correo con el enlace a
  `/reset-password#token=…` y responde 202.
- Con un correo sin cuenta no se manda nada y responde el mismo 202.
- Los dos 202 tardan al menos 1 segundo.
- El cuarto pedido de una IP en 10 minutos responde 429 y no manda nada.
- Pedir otro enlace invalida el anterior.
- Pedir otro enlace antes de un minuto responde 202, no manda otro correo y el
  anterior sigue sirviendo.
- Un correo inválido responde 400.

Crear la contraseña nueva:
- Con el último enlace, antes de la hora, guarda la contraseña nueva como
  definitiva, cierra todas las sesiones y responde 204.
- Después, iniciar sesión funciona con la nueva y no con la anterior, y un
  refresh token de antes ya no renueva la sesión.
- El mismo enlace no sirve dos veces.
- Un enlace vencido, uno anterior al último o uno inventado responden 400
  `INVALID_TOKEN` y no cambian nada.
- Una contraseña que no cumple las reglas responde 400 con su mensaje y no
  gasta el enlace.
- El sexto intento de una IP en 1 minuto responde 429.
- Si la contraseña se guardó pero cerrar las sesiones falla dos veces, responde
  500 con el mensaje que dice que la contraseña cambió.
- Ni el token, ni el enlace, ni la contraseña aparecen en los logs.

## Fuera de alcance

- Las pantallas de platform: van en su plan, después de esta spec.
- El correo de «invitación pendiente»: con las invitaciones.
