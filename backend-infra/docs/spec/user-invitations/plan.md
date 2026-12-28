# Plan: usuarios e invitaciones

Cómo se implementa `spec.md` (#265).

## Quién escribe cada ítem

La regla es que un subdominio no importa a otro, y una invitación toca la
persona (usuario, Cognito, invitación) y su acceso (membership) en el mismo
pedido. La transacción no se puede partir entre dos subdominios, así que:

- **`organizations` invita.** Ya es dueño de la membership. Además crea a la
  persona invitada (el usuario de Cognito sin contraseña y el ítem `USER`) y
  escribe la invitación, con sus propios esquemas, sólo con los atributos que
  escribe.
- **`users` acepta.** La página del link, la contraseña y recuperar la
  contraseña de un invitado: lee la invitación, la borra, y quita
  `PasswordPending` del usuario. Para renovar la invitación desde «recuperar la
  contraseña» escribe el mismo ítem.
- **La spec dice que la invitación «lo escribe `users`»;** el plan la deja en
  `organizations`, que es quien invita, y `users` la lee, la borra y la renueva.
- **El usuario y la invitación tienen dos escritores.** Una prueba de contrato
  por cada uno (`contracts.test.ts`) comprueba que lo que escribe
  `organizations` es lo que leen `users` y `authorization` (la sesión, el
  inicio de sesión, «Mi perfil»). AGENTS.md («Estructura») se corrige en la
  parte que lo introduce.

## Claves

- `invitationPk(userId)` → `INVITATION#<userId>`, `SK = !`, en
  `src/dynamodb/keys.ts`.
- Lo demás ya existe: `USER#`, `USER_EMAIL#` (GSI1), `COGNITO#` (GSI2), la
  membership en `USER#<id>` / `MEMBERSHIP#<recurso>` con GSI1 bajo el recurso,
  y las citas bajo `CLINIC#` en GSI1.

## Lecturas

- **Los miembros de una sede:** GSI1 `CLINIC#<id>` con `begins_with(GSI1SK,
  MEMBER#)`, sólo `ItemType = MEMBERSHIP`. Los usuarios, con un `GetItem` por
  persona sobre `USER#<id>`, en paralelo: los miembros de una cuenta son pocos,
  y `GetItem` no deja claves sin procesar como `BatchGetItem`.
- **Los de una organización:** lo mismo bajo `ORG#<id>` y bajo cada sede
  (`findClinicIds`), agrupado por persona.
- **El correo:** GSI1 `USER_EMAIL#<correo>`. Si es de otra cuenta, como si no
  existiera.
- **Las citas pendientes de un médico en una sede:** GSI1 `CLINIC#<id>` desde
  ahora (`appointmentGsiSkBound`) hasta `APPOINTMENT_GSI_SK_UPPER_BOUND`,
  filtradas por `DoctorUserId` y estado `PENDING` o `CONFIRMED`. Railway cuenta
  también `COMPLETED`, pero una cita futura nunca lo está. `organizations`
  declara su esquema de la cita, con su prueba de contrato.
- **El dueño:** `OwnerUserId` de `ACCOUNT#<id>`, con `account-owners`.
- **Las especialidades** salen ordenadas por nombre, como en Railway: se
  guardan en el orden en que se eligieron.

## Escrituras al invitar

1. Si el correo no tiene usuario, `AdminCreateUser` con el correo como nombre y
   `SUPPRESS`. Si Cognito responde que ya existe, se relee por el correo: otro
   pedido lo acaba de crear.
2. Una `TransactWriteItems` con:
   - el usuario nuevo, condicionado a que no exista;
   - la membership, condicionada a lo que se leyó (que no exista, o su rol);
   - las membership de médico al promover, o el borrado de las que se quitan
     al bajar.

   Si se cancela por una condición, 409 «Alguien acaba de cambiar…». El usuario
   de Cognito de un usuario que no llegó a guardarse se borra.
3. **La invitación,** si `PasswordPending` y no se mandó otra hace menos de 5
   minutos: un `PutItem` condicionado a
   `attribute_not_exists(PK) OR IssuedAt <= :haceCincoMinutos`, y después el
   correo con la plantilla `user-invitation`. Si el correo falla, se borra la
   invitación recién escrita, condicionado a su `SecretHash`, y responde 500.
   **Diferencia con Railway:** allí el correo iba dentro de la transacción, y
   si fallaba el link anterior seguía sirviendo. Aquí ya se reemplazó: el link
   anterior deja de servir aunque no llegue el nuevo. Volver a invitar lo
   reenvía.

## Rutas

| Lambda | Ruta | Policy |
|---|---|---|
| `ListClinicUsersFunction` | `GET api/clinics/{resourceId}/users` | `roles: [ADMIN]`, `CLINIC` |
| `ListOrganizationUsersFunction` | `GET api/organizations/{resourceId}/users` | `roles: [ADMIN]`, `ORGANIZATION` |
| `LookupOrganizationUserFunction` | `POST api/organizations/{resourceId}/users/lookup` | `roles: [ADMIN]`, `ORGANIZATION` |
| `InviteClinicUserFunction` | `POST api/clinics/{resourceId}/invitations` | `roles: [ADMIN]`, `CLINIC` |
| `InviteOrganizationUserFunction` | `POST api/organizations/{resourceId}/invitations` | `roles: [ADMIN]`, `ORGANIZATION` |
| `UpdateDoctorSpecialtiesFunction` | `PUT api/organizations/{resourceId}/clinics/{clinicId}/doctors/{doctorUserId}/specialties` | `roles: [ADMIN]`, `ORGANIZATION` |
| `ViewInvitationFunction` | `POST api/invitations/view` | pública |
| `AcceptInvitationFunction` | `POST api/invitations/accept` | pública |
| `SetInvitationPasswordFunction` | `POST api/invitations/password` | pública |

- `{clinicId}` y `{doctorUserId}` entran a `SCOPED_PATH_PARAMETERS`.
- WAF: `/api/invitations*` suma la regla de 30 pedidos por minuto por IP y la
  de `x-real-ip` obligatoria, como el link de la cita.
- La plantilla `user-invitation` se suma a las de SES, con el nombre de la
  persona, el recurso y el link.

## Diferencias con Railway en la organización (parte 4)

- **Al bajar a un administrador, su membership de médico se borra con sus
  especialidades.** Railway la marcaba como borrada y conservaba el perfil:
  si vuelve, aquí se eligen de nuevo.
- **Los pasos comunes de invitar** (Cognito, la transacción y el correo)
  están en `application/invitee-steps.ts` y los usan las dos rutas.
- **En una organización con más de 98 sedes no se puede promover a nadie**
  (una transacción de DynamoDB tiene como mucho 100 ítems): el pedido falla
  con 500. Invitar a un `USER` o bajar a un administrador sí funciona.
- **«El rol del dueño no se puede cambiar» sólo impide quitarle poder:** bajarlo
  de `ADMIN` en la organización o sacarlo de médico en una sede. Subirlo sí se
  puede: si no, un `ADMIN` que crea su propia organización podría sumar al
  dueño como `USER` y dejarlo fijo ahí.
- **Riesgos aceptados, como en Railway:**
  - una reserva que entra entre contar las citas pendientes y la transacción
    (o que todavía no llegó al índice) no se ve, y el médico sale de esa sede
    aunque tenga esa cita;
  - Railway serializaba promover y bajar con el alta de sedes. Aquí todavía no
    hay «Agregar sede»: su spec tiene que resolver que una sede nueva sume como
    médicos a los administradores que se estén promoviendo a la vez.

## Decisiones del humano después de la spec

- **Sin tope de invitaciones por cuenta** (26 de diciembre de 2026), como
  Railway: el enfriamiento sigue siendo por persona. Riesgo aceptado: una
  cuenta puede mandar muchas invitaciones con un texto que ella escribe.
- **El 422 por un correo de otra cuenta se queda, como en Railway**
  (28 de diciembre de 2026; el humano no pidió cambiarlo). Riesgo aceptado:
  una cuenta puede saber si un correo ya es de otra cuenta de WizyDoc.
- **El registro libera al invitado sin contraseña**
  (`docs/spec/invitee-sign-up`), para que invitar un correo ajeno no lo
  bloquee. Va como parte 8, antes de platform.

## Partes

| Parte | Qué entrega | Tamaño |
|---|---|---|
| 1 | La spec (#265) y este plan. | — |
| 2a | Las lecturas de DynamoDB: miembros, personas y citas pendientes, con sus contratos. | ~250 |
| 2b | Los miembros de la sede y los de la organización. | ~300 |
| 2c | Buscar a una persona por su correo. | ~200 |
| 3a | Las piezas de la invitación: la clave, el token, su repositorio con el enfriamiento, el usuario de Cognito sin contraseña y el correo con su plantilla. | ~340 |
| 3b | La escritura de la persona y sus membership en una transacción (`IMemberAssignments`), con sus contratos. | ~200 |
| 3c-1 | Invitar a una sede: el caso de uso, con sus reglas de rol y la limpieza del usuario de Cognito suelto. | ~330 |
| 3c-2 | Invitar a una sede: la ruta y la infraestructura. | ~230 |
| 4 | Invitar a la organización: promover y bajar al administrador. | ~300 |
| 5 | Cambiar las especialidades de un médico de la sede. | ~200 |
| 6 | El link: ver, aceptar y crear la contraseña, con WAF. | ~400 |
| 7 | Recuperar la contraseña de un invitado. | ~100 |
| 8 | El invitado que se registra por su cuenta (`invitee-sign-up`). | ~200 |
| 9 | Platform: plan y código. | — |

Cada parte lleva sus pruebas por criterio, y la 3 la clave de la invitación.
