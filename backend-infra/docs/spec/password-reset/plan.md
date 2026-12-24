# Plan: recuperar la contraseña

Cómo se implementa [la spec](./spec.md), en `users`.

## El token

`<userId>.<secreto>`: el id del usuario (ULID) y 32 bytes al azar en
base64url.
- El id dice qué ítem leer sin un índice nuevo. No es un secreto: el enlace
  sólo llega al buzón del usuario.
- Del secreto se guarda el SHA-256 (`SecretHash`) en
  `PASSWORD_RESET#<userId>`, con `CreatedAt`, `ExpiresAt` (1 hora) y
  `DeleteAfter`.
- Pedir otro enlace reemplaza el ítem, con la condición de que el anterior
  tenga al menos un minuto: sólo sirve el último y nadie invalida el de otro
  en ráfaga.

## Pasos

**Pedir el enlace** (`request-password-reset`):
1. El límite de la IP (`PASSWORD_RESET_SEND_ATTEMPTS`, 3 cada 10 minutos).
2. Busca el usuario por correo en GSI1 (`USER_EMAIL#`). Si no existe, termina.
3. Guarda el ítem y manda el correo con SES (plantilla `password-reset`). Si
   el anterior tiene menos de un minuto, no hace nada.
4. El handler espera a que pase 1 segundo desde que empezó, en el 202 y en el
   500.

**Crear la contraseña nueva** (`reset-password`):
1. El límite de la IP (`PASSWORD_RESET_ATTEMPTS`, 5 por minuto).
2. Valida la contraseña nueva antes que el token: una regla rota no gasta el
   enlace.
3. Gasta el enlace: `DeleteItem` con la condición
   `SecretHash = :secretHash AND ExpiresAt > :now`. Si falla, `INVALID_TOKEN`.
4. Lee el `CognitoSub` del usuario, guarda la contraseña como definitiva
   (`AdminSetUserPassword`) y cierra todas las sesiones
   (`AdminUserGlobalSignOut`). Cerrar se reintenta una vez; si vuelve a fallar,
   el 500 dice que la contraseña cambió.

## Capas (`users`)

- **Dominio:**
  - `password-reset.entity.ts`, el token y su hash;
  - el repositorio `password-reset.repository.ts`;
  - `IUserRepository` suma la búsqueda por correo y el `CognitoSub` por id.
- **Aplicación:**
  - `request-password-reset.usecase.ts` y `reset-password.usecase.ts`;
  - el puerto `password-reset-emails.port.ts`.
- **Infraestructura:**
  - el repositorio en DynamoDB;
  - el correo con SES;
  - los dos límites en `ip-rate-limit.ts`;
  - `setPassword` y `signOutEverywhere` del `CognitoIdentityProvider`, que ya
    existen.

## Infraestructura

| Lambda | Tabla | Otros |
|---|---|---|
| `RequestPasswordResetFunction` | `PutItem` `PASSWORD_RESET#*`, `UpdateItem` `PASSWORD_RESET_SEND_ATTEMPTS#*`, índice GSI1 sólo en `USER_EMAIL#*` | SES con la plantilla `password-reset` |
| `ResetPasswordFunction` | `DeleteItem` `PASSWORD_RESET#*`, `GetItem` `USER#*`, `UpdateItem` `PASSWORD_RESET_ATTEMPTS#*` | Cognito `AdminSetUserPassword` y `AdminUserGlobalSignOut` |

Las dos rutas son públicas, con la clave de platform, en `api/auth/password-reset`.
