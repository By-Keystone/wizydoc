# Plan: cambiar la contraseña desde «Mi perfil»

Cómo se implementa [la spec](./spec.md), en `users`.

## Cognito

Sin ítems ni índices nuevos en DynamoDB. El usuario de Cognito se nombra por su
`sub`, que la policy ya leyó (`SessionUser.cognitoSub`). La spec dice comprobar
la actual «con el correo del usuario»: con `signInAliases: { email: true }` el
correo es un alias del mismo usuario, así que el `sub` comprueba la misma
contraseña con el mismo bloqueo, sin leer el correo.

| Paso | Llamada |
|---|---|
| Comprobar la actual | `AdminInitiateAuth` (`ADMIN_USER_PASSWORD_AUTH`) con el `sub` y la actual |
| Guardar la nueva | `AdminSetUserPassword` con `Permanent: true` |
| Cerrar las sesiones | `AdminUserGlobalSignOut` |
| Abrir la nueva | `AdminInitiateAuth` con la nueva |

- `NotAuthorizedException` al comprobar: «Password attempts exceeded» es el
  bloqueo (429); cualquier otro, la actual no coincide (400).
- Un fallo en los pasos 3 o 4 responde el 500 que dice que la contraseña sí
  cambió, y deja en el log el paso y el nombre del error.
- Sin verificar contra Cognito real: si el token del paso 4 sale revocado por
  emitirse en el mismo segundo que el paso 3. Se prueba en staging antes de
  usar la ruta desde platform.

## Capas (`users`)

- **Puertos:**
  - `ISessionProvider` suma `checkPassword({ cognitoSub, password })`, con el
    mismo resultado que `signIn` (`accepted`, `rejected`, `locked-out`);
  - `IIdentityProvider` suma `setPassword` y `signOutEverywhere`.
- **Aplicación:** `change-password.usecase.ts`, con su esquema
  (`currentPassword` de 1 a 256; `newPassword`, `passwordSchema`).
- **Infraestructura:** `CognitoSessionProvider.checkPassword` y
  `CognitoIdentityProvider.setPassword` y `signOutEverywhere`.
- **Handlers:** `change-password.http.ts` y `.handler.ts`, con
  `handlePrivateRoute`. Sólo se registra `errorName`, nunca la entrada.

## Infraestructura

`ChangePasswordFunction`, en `POST /api/users/me/password`:

- policy `{}` (sesión, correo confirmado y onboarding terminado);
- sin permisos de tabla más allá de la policy;
- Cognito: `AdminInitiateAuth`, `AdminSetUserPassword`,
  `AdminUserGlobalSignOut` y `DescribeUserPoolClient`;
- variables `TABLE_NAME`, `USER_POOL_ID` y `PLATFORM_CLIENT_ID`.

## Pruebas

- `test/subdomains/users/change-password.test.ts`: los criterios, con dobles.
- `cognito.test.ts` y `cognito-session.test.ts`: los comandos y sus errores.
- `test/infra/backend-stack.test.ts`: la ruta, su policy y sus permisos.
