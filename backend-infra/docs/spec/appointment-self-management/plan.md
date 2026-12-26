# Plan: autogestión de la cita

Cómo se implementan [la spec](./spec.md) y [sus
correcciones](../manage-link-corrections/spec.md), en `appointments`. Este
plan cubre la parte 2 (el link y «ver»); las demás suman su sección cuando
lleguen.

## El límite por IP

Va en su propia parte (ver «Partes»): saca `ip-rate-limit.ts` de `users` a
código compartido y suma un ítem nuevo, `MANAGE_LINK_ATTEMPTS#<ip>`, que se
acuerda con el humano antes de escribir su clave en `keys.ts`.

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

## Infraestructura

| Lambda | Tabla |
|---|---|
| `GetManagedAppointmentFunction` | `GetItem` en `APPOINTMENT#*`, `ACCOUNT#*`, `CLINIC#*`, `USER#*` |

Ruta pública con la clave de platform: `POST api/booking/manage`.

`ReserveAppointmentFunction` no cambia de permisos: el hash va en el mismo
`PutItem` de la cita.

## Partes

La parte del límite se suma como la 3, así que cancelar, reprogramar y
platform pasan a ser la 4, la 5 y la 6.

1. La spec (#245).
2. El link: el token al reservar, «Gestionar mi cita» en el correo, «ver» y
   la spec de correcciones.
3. El límite por IP de las rutas del link: `ip-rate-limit.ts` a código
   compartido y `MANAGE_LINK_ATTEMPTS#<ip>`.
4. Cancelar, con sus correos.
5. Reprogramar, los horarios y sus correos.
6. Platform.
