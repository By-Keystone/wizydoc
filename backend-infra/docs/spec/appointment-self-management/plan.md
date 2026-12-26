# Plan: autogestión de la cita

Cómo se implementan [la spec](./spec.md) y [sus
correcciones](../manage-link-corrections/spec.md), en `appointments`. Este
plan cubre la parte 2 (el link y «ver»); las demás suman su sección cuando
lleguen.

## El límite por IP

Va en su propia parte (ver «Partes»), con AWS WAF delante de la API y sin
ítems en la tabla: [su plan](../manage-link-corrections/plan.md).

## El botón del correo antes que la página

Desde esta parte, el correo de una reserva de pago trae «Gestionar mi cita»,
pero la página de platform sigue leyendo el api de Railway hasta la parte 6.
Sólo se nota en staging: en producción las reservas pasan por Railway hasta el
corte, que va después de la parte 6.

## El token

`<appointmentId>.<secreto>`: el id de la cita (ULID) y 32 bytes al azar en
base64url.
- El id dice qué ítem leer sin un índice nuevo.
- Del secreto se guarda el SHA-256 en `AccessSecretHash`, en el ítem de la
  cita. Se compara con `timingSafeEqual`.
- Sólo se crea al reservar en un plan de pago: una cita de Gratis no tiene
  hash y ningún token la abre, tampoco si la cuenta sube de plan después
  (como en el api de Railway, donde el link sólo salía en el correo).
- `RescheduleCount` se escribe en 0 al reservar; si falta, vale 0.

## Abrir el link

`ManagedAppointments.open(token, now)` lo usan «ver», cancelar y reprogramar:
1. Lee el token (`readAccessToken`): ULID y secreto de 43 caracteres.
2. Lee la cita por id (`GetItem` consistente en `APPOINTMENT#<id>`).
3. Compara el hash. Sin hash guardado, no abre.
4. Si la cita ya empezó, no abre.
5. Lee el plan de la cuenta: sin suscripción o en Gratis, no abre. Se revisa
   en cada pedido, así que bajar a Gratis apaga los links ya enviados.

Cualquier falla responde lo mismo: 404 `{message: "Este enlace ya no está
disponible.", code: "NOT_FOUND"}`.

## «Ver»

`GetManagedAppointmentUseCase` arma la vista con la sede (`findClinic`) y el
nombre del médico (`findDoctorName`, con su tratamiento), en paralelo. No lee
la ficha (correcciones, punto 1). Si ya no está la sede, el link no sirve.

El handler lee el token del cuerpo, responde con `cache-control: no-store` y,
si algo falla, registra sólo el nombre del error: ni el token ni datos del
paciente.

## Cancelar

`CancelManagedAppointmentUseCase`, en `POST /api/booking/manage/cancel`:
1. Abre el link (`ManagedAppointments.open`); si no sirve, 404.
2. Valida el cuerpo: `reason` de la lista (`domain/cancellation.ts`, con los
   textos del api de Railway) y `expectedScheduledAt` opcional
   (`managed-wall-time.schema.ts`, que usará también reprogramar). Si no, 400.
3. Si la cita ya no está activa o su hora no es la esperada, 409
   `APPOINTMENT_CHANGED`. Si faltan menos de 12 horas, 409
   `CANCEL_NOT_ALLOWED`.
4. Una transacción:
   - `Update` de la cita a `CANCELLED`, con `CancelledAt` y
     `CancellationReason`, con la condición de que siga `PENDING` o
     `CONFIRMED` y a la misma hora de pared;
   - `Delete` del horario tomado (`SLOT#…`), sólo si es de esta cita.
   Si falla una condición o choca con otra escritura, 409
   `APPOINTMENT_CHANGED`. Un pedido doble, como el segundo clic, también.
5. Responde la vista de la cita cancelada. La reserva sigue contando en el mes:
   no se toca `BOOKINGS#…`.

### Los avisos de la cancelación (4b)

Después de la transacción, dos correos de SES, cada uno por su lado: si falla
uno, el otro sale y la respuesta sigue siendo 200. Un error se registra sólo
por su nombre.
- **Al paciente** (`appointment-cancelled-patient`, «Tu cita ha sido
  cancelada»): con el mismo link de la cita, al correo que se escribió al
  reservar (`ContactEmail` en la cita) y sin nombre. No va a la ficha, como en
  el api de Railway: su correo lo pudo poner otra persona
  ([spec](../manage-link-contact-email/spec.md)). La reserva guarda ese correo
  junto con el hash del link.
- **Al médico** (`appointment-cancelled-doctor`, «Tu paciente ha cancelado su
  cita en <sede>»): la fecha, la especialidad y el motivo, con el link a su
  panel. Sin datos del paciente. El correo y el nombre del médico salen de su
  `USER#` (`DynamoDBOwnerContacts.findUser`, con su prueba de contrato).

## Infraestructura

| Lambda | Tabla |
|---|---|
| `GetManagedAppointmentFunction` | `GetItem` en `APPOINTMENT#*`, `ACCOUNT#*`, `CLINIC#*`, `USER#*` |
| `CancelManagedAppointmentFunction` | `GetItem` en los mismos, sin la ficha; `UpdateItem` en `APPOINTMENT#*`; `DeleteItem` en `SLOT#*`; SES con sus dos plantillas |

Rutas públicas con la clave de platform: `POST api/booking/manage` y `POST api/booking/manage/cancel`, detrás del límite por IP de WAF.

`ReserveAppointmentFunction` no cambia de permisos: el hash va en el mismo
`PutItem` de la cita.

## Partes

La parte del límite se suma como la 3, así que cancelar, reprogramar y
platform pasan a ser la 4, la 5 y la 6.

1. La spec (#245).
2. El link: el token al reservar, «Gestionar mi cita» en el correo, «ver» y
   la spec de correcciones.
3. El límite por IP de las rutas del link, con AWS WAF.
4. Cancelar: 4a la ruta y la transacción, 4b los correos al paciente y al
   médico.
5. Reprogramar, los horarios y sus correos.
6. Platform.
