# Plan: los correos al dueño al 80 % y al 100 %

Cómo se implementa [la spec](./spec.md), en `appointments`, dentro de
reservar.

## DynamoDB

**Sin ítems nuevos.** El ítem de las reservas del mes
(`BOOKINGS#<accountId>#<AAAA-MM>` / `!`, de la spec 1) suma dos atributos,
acordados con el humano el 9 de diciembre de 2026:

| Atributo | Tipo | Qué guarda |
|---|---|---|
| `WarningSentForCaps` | conjunto de números | Los topes para los que ya salió el aviso del 80 % ese mes |
| `CapReachedSentForCaps` | conjunto de números | Los topes para los que ya salió el aviso del 100 % ese mes |

- **Un ítem por mes de Lima:** el mes nuevo empieza sin marcas, sin borrar
  nada el día 1. El mes es `bookingMonth` de la cita (`clinicMonthOf`).
- **Por tope, no «sí o no»:** con un cambio de plan en el mes, el aviso del
  tope nuevo sale aunque ya haya salido el del anterior (e-2).
- **Marcar es la condición:** `ADD <atributo> :tope` con
  `attribute_exists(PK) AND (attribute_not_exists(<atributo>) OR NOT
  contains(<atributo>, :topeNumero))`. De dos reservas a la vez, sólo una
  marca, y sólo la que marca manda el correo.
- **El uso del mes** se lee con `GetItem` consistente, después de la
  transacción de la reserva, con `Count` y los dos conjuntos.

**Lecturas de otro subdominio** (`users`, con su prueba de contrato):

| Qué | Operación | Clave |
|---|---|---|
| El dueño de la cuenta | `GetItem` | `ACCOUNT#<id>` / `!` (`OwnerUserId`) |
| Su correo y su nombre | `GetItem` | `USER#<id>` / `!` (`Email`, `GivenName`, `FamilyName`) |

## Capas

- **Dominio:**
  - `cap-notice.ts`: el umbral del 80 % (redondeado hacia arriba), qué aviso
    toca según el uso del mes y el tope, y el nombre del mes y del 1 del mes
    siguiente en español;
  - `monthly-cap.ts` suma el nombre de cada plan y su plan siguiente;
  - el contrato del repositorio de citas suma `findMonthUsage` y
    `markCapNoticeSent`.
- **Aplicación:**
  - `monthly-cap-notifier.ts`: con tope y plan siguiente, lee el uso, decide
    el aviso, busca al dueño, marca y manda;
  - el puerto `owner-contacts.port.ts` y `appointment-emails.port.ts` suma
    `sendMonthlyCapNotice`;
  - reservar llama al notificador después del correo al paciente, dentro de
    un `try`: si falla, sólo el log (`errorName`) y 201.
- **Infraestructura:**
  - `AppointmentRepository` implementa los dos métodos;
  - `owner-contacts.ts` lee la cuenta y el usuario;
  - `SesAppointmentEmails` arma el link de WhatsApp («Pedir el plan»), como
    el api de Railway, y el del panel de la sede
    (`<FRONTEND_URL>/account/<cuenta>/clinic/<sede>/dashboard`).
- **Plantillas de SES:** `monthly-cap-warning` y `monthly-cap-reached`, en
  `infra/email-templates/`, con el texto de la spec.

## Infraestructura

`ReserveAppointmentFunction`:

- suma `GetItem` en `BOOKINGS#*`;
- suma `ses:SendTemplatedEmail` con las dos plantillas nuevas;
- suma las variables `FRONTEND_URL`, `MONTHLY_CAP_WARNING_TEMPLATE` y
  `MONTHLY_CAP_REACHED_TEMPLATE`.

## Pruebas

- `booking-cap-emails.test.ts`: los criterios, con el notificador y reservar.
- `dynamodb.test.ts`: leer el uso del mes y marcar un aviso (clave, condición,
  conjunto).
- `contracts.test.ts`: el dueño de la cuenta que escribe `users`.
- `appointment-emails.test.ts`: la plantilla, los datos y los dos links.
- `test/infra/backend-stack.test.ts`: los permisos y las plantillas de
  reservar.
