# Usuarios e invitaciones

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»).
- **Por qué:** con `BACKEND=serverless` no se puede ver quién tiene acceso a
  una sede u organización, invitar a nadie ni cambiar las especialidades de
  otro médico. Un consultorio no puede sumar a su segundo médico ni a su
  recepcionista.
- **Paridad:** hace lo mismo que el api de Railway:
  - las rutas `/clinic/:id/users`, `/clinic/:id/invitations`,
    `/organization/:id/users`, `/organization/:id/users/lookup`,
    `/organization/:id/invitations`,
    `/organization/:id/clinics/:clinicId/doctors/:doctorProfileId/specialties`
    y `/user-invitation/*`;
  - `InviteUserUseCase`, `GetClinicUsersQuery`, `GetOrganizationUsersQuery`,
    `LookupAccountUserQuery` y los tres casos de uso de la invitación.
- **Decidido por el humano el 26 de diciembre de 2026:** un ítem nuevo, la
  invitación, una por persona (ver «Ítems»). Sin índices nuevos.

## Qué cambia respecto de Railway

| Railway | Con esta spec |
|---|---|
| Una invitación por membership: un link por cada sede u organización. | Una por persona: invitarla a otra sede renueva su único link. Railway ya enfriaba el reenvío por persona. |
| El token son 64 hex en la ruta (`/user-invitation/:token`). | `<userId>.<secreto>`, como el de recuperar la contraseña, y siempre en el cuerpo: en la ruta quedaría en los logs del gateway. |
| Las especialidades son ids del catálogo de la organización. | Nombres de la lista fija de WizyDoc (`doctor-specialties`), de 1 a 5, como en «Mi perfil». |
| El médico tiene un `doctorProfileId`. | El médico es su usuario (`doctorUserId`), como en el horario. |
| Al crear la contraseña inicia sesión con una cookie de Better Auth. | Devuelve los tokens de Cognito, como el inicio de sesión. |
| Los usuarios se listan por la fecha de su membership. | Por la de su usuario (el ULID), que es el orden de `GSI1SK`: la membership no guarda su fecha. |

## Ítems

### La invitación (nuevo)

`PK = INVITATION#<userId>`, `SK = !`. Lo escribe `users`.

| Atributo | Qué es |
|---|---|
| `SecretHash` | SHA-256 del secreto del link; el secreto no se guarda. |
| `IssuedAt` | Cuándo se mandó el último link. |
| `ExpiresAt` | `IssuedAt` + 24 horas. |
| `ResourceName` | La sede u organización del último correo, para la página del link. |
| `InvitedBy` | El usuario que invitó. |
| `DeleteAfter` | `ExpiresAt`: el TTL lo borra solo. |

- Se borra al crear la contraseña.
- Renovarla invalida el link anterior: cambia `SecretHash`.
- **El reenvío se enfría 5 minutos por persona:** dentro de ese plazo no se
  manda otro correo, y la escritura lo comprueba en su condición (dos pedidos
  a la vez no mandan dos correos).

### El usuario invitado

- Es un ítem `USER#<id>` como el del registro, con su nombre, apellido,
  teléfono y la cuenta de quien invita. Lleva `PasswordPending: true` hasta
  que crea su contraseña.
- **Su usuario de Cognito se crea al invitar,** con el correo como nombre de
  usuario y sin contraseña ni correo de Cognito (`MessageAction: SUPPRESS`).
  Es lo que garantiza un usuario por correo, como en el registro: dos
  invitaciones a la vez al mismo correo no crean dos usuarios.
- Nace confirmado y con el onboarding terminado: no hace el de los dueños.

### La membership

El mismo ítem `MEMBERSHIP` de hoy, con `Specialties` en la de un médico de
sede. Invitar la crea o le cambia el rol. **El acceso no depende de la
invitación,** como en Railway: la membership existe desde que se invita, y el
correo sólo sirve para crear la contraseña.

## Rutas privadas

Todas exigen la sesión, el onboarding terminado y ser `ADMIN` del recurso del
camino (el rol de la policy, también heredado). La cuenta es la de la
membership. Un recurso de otra cuenta responde 404.

### `GET /api/clinics/{resourceId}/users`

Los miembros de la sede:

```json
[{ "userId": "01J…", "name": "Ana", "lastName": "Rojas", "email": "…",
   "phone": "…", "role": "DOCTOR", "specialties": ["Pediatría"] }]
```

- Sólo las membership directas de la sede. `specialties` es `[]` salvo en
  `DOCTOR`.

### `GET /api/organizations/{resourceId}/users`

Una fila por persona con todos sus accesos en la organización:

```json
[{ "name": "…", "lastName": "…", "email": "…", "phone": "…",
   "invitationStatus": "pending",
   "accesses": [{ "clinicId": null, "clinicName": null, "role": "ADMIN" },
                { "clinicId": "01J…", "clinicName": "Sede Miraflores", "role": "DOCTOR" }] }]
```

- `invitationStatus`: `"pending"` mientras no tiene contraseña, si no `null`.
- `accesses`: primero el de la organización, después las sedes por nombre.

### `POST /api/organizations/{resourceId}/users/lookup`

Busca a una persona de la cuenta por su correo, para precargar el formulario
de invitar. El correo va en el cuerpo (`{ "email" }`) para que no quede en
los logs.

```json
{ "user": { "name": "…", "lastName": "…", "phone": "…",
  "isAccountOwner": false, "organizationRole": "ADMIN",
  "clinics": [{ "clinicId": "01J…", "role": "DOCTOR",
                "specialties": ["Pediatría"], "pendingAppointments": 2 }] } }
```

- `{ "user": null }` si no hay nadie con ese correo en la cuenta, también si
  es de otra cuenta.
- `pendingAppointments`: sus citas pendientes o confirmadas desde ahora, en
  esa sede.

### `POST /api/clinics/{resourceId}/invitations`

`{ email, name, lastName, phone, role: "DOCTOR" | "USER", specialties? }`.

### `POST /api/organizations/{resourceId}/invitations`

`{ email, name, lastName, phone, role: "ADMIN" | "USER" }`.

Las dos responden 200 con
`{ outcome: "created" | "revived" | "updated", invitationSent, message }`, y
al bajar a un administrador, también `stoppedAttending` y `stillAttending`:

- **El correo** se pasa a minúsculas. Si ya es de otra cuenta, 422 «Ya existe
  una cuenta con este correo en otra cuenta».
- **Un médico** necesita de 1 a 5 especialidades de la lista; si no, 400
  «Elige de 1 a 5 especialidades de la lista.».
- **Quién no cambia de rol** (409):
  - un `ADMIN` directo de una sede: «El rol de un administrador de la sede no
    se puede cambiar.»;
  - uno mismo: «No puedes cambiar tu propio rol.»;
  - el dueño de la cuenta: «El rol del dueño de la cuenta no se puede
    cambiar.».
- **Promover a `ADMIN` de la organización** lo deja como médico, sin
  especialidades, de cada sede de la organización.
- **Bajarlo a `USER`** quita sus membership de médico en las sedes donde no
  tiene citas pendientes desde ahora; donde tiene, sigue como médico.
  `stoppedAttending` y `stillAttending` dicen cuáles, ordenadas por nombre.
- **El correo de invitación** sale sólo si la persona no tiene contraseña y
  no se le mandó otro en los últimos 5 minutos. El link es
  `<FRONTEND_URL>/invite/accept?token=<token>` y dura 24 horas.
- **`message`:** los mismos textos que Railway (`buildMessage` y
  `stepDownSummary`), por ejemplo «Invitación enviada. Ana Rojas aparece en
  los usuarios de Sede Miraflores.».
- **Atomicidad:** la membership, el usuario y sus memberships de médico se
  escriben en una sola transacción, condicionada a lo que se leyó. Si otro
  pedido cambió el acceso de esa persona entre la lectura y la escritura,
  409 «Alguien acaba de cambiar el acceso de esta persona. Vuelve a
  intentarlo.».
- **Si falla el correo,** la invitación queda sin enviar y el pedido responde
  500: volver a invitar la reenvía.

### `PUT /api/organizations/{resourceId}/clinics/{clinicId}/doctors/{doctorUserId}/specialties`

Un administrador cambia las especialidades de un médico de una sede de su
organización: `{ "specialties": [...] }`, de 1 a 5 de la lista. Responde 200
con `{ "specialties" }`.

- La sede tiene que ser de la organización del camino, y el médico tener una
  membership directa `DOCTOR` en ella. Si no, 404.
- `{clinicId}` y `{doctorUserId}` se suman a los parámetros del camino que
  admite `addPrivateRoute`, junto a `{patientId}`: el handler los comprueba
  contra la organización de la membership.

## Rutas públicas: el link de la invitación

Sin sesión, con la clave de platform. El token va en el cuerpo, y la IP en
`x-real-ip`. WAF limita estas rutas por IP como las del link de la cita (30
pedidos por minuto).

### `POST /api/invitations/view`

`{ token }` → 200 `{ name, resourceName, step: "set_password" | "login" }`.

- `step` es `login` si la persona ya tiene contraseña.
- Un token que no sirve (mal formado, renovado o de nadie) responde 400 «El
  enlace de invitación no es válido o ya expiró».
- Uno vencido responde 410 «Este link expiró. Pide al administrador que te
  envíe una invitación nueva.».

### `POST /api/invitations/accept`

`{ token }`, para quien ya tiene contraseña: borra la invitación y responde
200 `{ step: "login" }`. Si todavía no tiene contraseña, 422 «Primero define
tu contraseña desde el enlace de invitación» y la invitación queda.

### `POST /api/invitations/password`

`{ token, password }`, con la misma regla de contraseña que el registro.

- Pone la contraseña en Cognito, quita `PasswordPending`, borra la invitación
  e inicia la sesión.
- Responde 200 con los tokens, como `POST /api/auth/sign-in`, más `accountId`.
- El token sirve una sola vez: el borrado de la invitación está condicionado a
  su `SecretHash`.
- Si ya tiene contraseña, 422 «Ya tienes una contraseña. Inicia sesión para
  aceptar la invitación.».

## Recuperar la contraseña de un invitado

Como en Railway: si quien pide recuperar su contraseña tiene `PasswordPending`,
no recibe el enlace de recuperar. Recibe otra vez la invitación, con el mismo
enfriamiento, y la respuesta sigue siendo el mismo 202.

## Fuera de alcance

- Quitar a alguien de una sede u organización: Railway tampoco lo tiene.
- La lista de las sedes de la organización y «Agregar sede»: su propia spec.
- Pasar a DynamoDB los usuarios, memberships e invitaciones de Railway: va con
  el corte.

## Criterios de aceptación

- Un administrador ve los miembros de su sede, con el rol y las
  especialidades de cada médico.
- Un administrador de la organización ve a cada persona una vez, con todos sus
  accesos y si su invitación está pendiente.
- Quien no es `ADMIN` recibe 403; una sede u organización de otra cuenta, 404.
- Buscar un correo de la cuenta trae sus datos, sus accesos y sus citas
  pendientes por sede; uno de otra cuenta, `null`.
- Invitar a un médico nuevo a una sede le da acceso desde ya, con sus
  especialidades, y le manda un correo con el link.
- Invitar de nuevo antes de 5 minutos no manda otro correo.
- Invitar un correo de otra cuenta responde 422 y no crea nada.
- Nadie cambia su propio rol, el del dueño ni el de un administrador directo
  de una sede.
- Promover a administrador lo deja como médico de todas las sedes; bajarlo
  quita las sedes donde no tiene citas pendientes y dice cuáles conserva.
- Un administrador cambia las especialidades de un médico de su sede; un
  médico de otra organización responde 404.
- Con el link, quien no tiene contraseña la crea y entra; el link no sirve
  dos veces.
- Un link renovado o vencido no sirve, con su mensaje.
- Quien ya tiene contraseña acepta y va a iniciar sesión.
- Un invitado sin contraseña que pide recuperarla recibe la invitación.
