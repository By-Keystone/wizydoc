# El link cerrado: el estado del portal y las reservas perdidas

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como cuarta parte del portal de reservas, primera mitad.
- **Sigue a** `docs/spec/booking-reserve/spec.md` (spec 3), que ya responde
  `BOOKING_CLOSED` al reservar con la cuenta en el tope.
- **Reemplaza en backend-infra** a dos rutas públicas del api de Railway:
  `GET /clinic/{id}/booking-status` y `POST /clinic/{id}/missed-bookings`.
- **Decidido por el humano el 9 de diciembre de 2026:**
  - la spec 4 se parte en dos: ésta, y después los correos al dueño al 80 % y
    al 100 % del tope;
  - las reservas perdidas se guardan una por visita, sin contador, y se
    borran solas al año.
- **Queda fuera:** mostrar al administrador cuántas reservas se perdieron
  (va con Inicio de la sede) y editar el contacto de la sede (va con su
  configuración).

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| `GET /clinic/{id}/booking-status` | `GET /api/booking/clinics/{clinicId}/status` |
| `POST /clinic/{id}/missed-bookings` | `POST /api/booking/clinics/{clinicId}/missed-bookings` |
| La visita de alguien con sesión de la misma cuenta no cuenta: lo decide el api, que lee la sesión. | Lo decide platform, que sabe si quien visita tiene sesión, y no llama a la ruta. El backend no recibe la sesión en una ruta pública. |
| El contacto de la sede se edita en su configuración. | Se lee del ítem de la sede (`PatientContact`), pero todavía no hay cómo editarlo en backend-infra: por ahora viene `null`. |
| Las mismas reglas del link cerrado y del máximo de 50 reservas perdidas por sede al día. | Iguales. |

## El link cerrado

La cuenta de la sede llegó al tope de su plan en el mes de Lima en curso: las
reservas que lleva ese mes son iguales o más que su tope (spec 3: Gratis 10,
Consultorio 150, Clínica 600; Red sin tope, nunca se cierra). Cerrado, el
link de **todas** las sedes de la cuenta deja de aceptar reservas.

## `GET /api/booking/clinics/{clinicId}/status`

Pública, con la clave de API.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | La sede existe. | `{ "isAcceptingBookings": true, "patientContact": null }`, o `{ "isAcceptingBookings": false, "patientContact": "<contacto o null>" }` |
| 400 | `clinicId` no es un ULID. | `{ "message": "No encontramos este consultorio." }` |
| 404 | La sede no existe. | `{ "message": "No encontramos este consultorio." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar este consultorio. Intenta de nuevo." }` |

El contacto sólo se devuelve con el link cerrado: con el link abierto, el
paciente reserva y no lo necesita.

## `POST /api/booking/clinics/{clinicId}/missed-bookings`

Pública, con la clave de API y sin cuerpo. La llama platform cuando un paciente
ve el link cerrado. Registra una reserva perdida sólo si:

- el link está cerrado;
- la sede tiene al menos un médico que recibe reservas (spec 2): sin médicos,
  el paciente no habría podido reservar igual;
- la sede lleva menos de 50 reservas perdidas registradas ese día de Lima.
  Sin ese máximo, un bucle contra la ruta pública inflaría el número.

En cualquier otro caso no registra nada y responde igual, para que la ruta no
diga nada del estado de la cuenta.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 204 | La sede existe, registre o no. | — |
| 400 | `clinicId` no es un ULID. | `{ "message": "No encontramos este consultorio." }` |
| 404 | La sede no existe. | `{ "message": "No encontramos este consultorio." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos registrar la visita. Intenta de nuevo." }` |

## Reservar con el link cerrado

`POST /api/booking/appointments` (spec 3), cuando responde `BOOKING_CLOSED`,
también registra una reserva perdida, con las mismas reglas. Si registrarla
falla, la respuesta al paciente no cambia.

## Fuera de alcance

- Los correos al dueño al 80 % y al 100 % (la otra mitad de la spec 4).
- Mostrar el uso del mes y las reservas perdidas en Inicio.
- Editar el contacto de la sede.
- No contar las visitas del personal: es de platform.

## Criterios de aceptación

`GET …/status`:

- Con la cuenta por debajo de su tope, acepta reservas y no devuelve el
  contacto.
- Con la cuenta en su tope, no acepta reservas y devuelve el contacto de la
  sede.
- Una sede de una cuenta en el tope tampoco acepta reservas, aunque las
  reservas del mes se hayan hecho en otra sede.
- Una cuenta en el plan Red siempre acepta reservas.
- El tope que cuenta es el del mes de Lima en curso: las reservas del mes
  anterior no cierran el link.
- Una sede que no existe responde 404.

`POST …/missed-bookings`:

- Con el link cerrado y un médico que recibe reservas, registra una reserva
  perdida y responde 204.
- Con el link abierto, no registra nada y responde 204.
- Sin médicos que reciban reservas en la sede, no registra nada y responde
  204.
- Con 50 reservas perdidas ese día en la sede, no registra la 51 y responde
  204; otra sede de la misma cuenta sí registra la suya.
- La reserva perdida se guarda en la cuenta y el mes de Lima de la visita.
- Una sede que no existe responde 404.

Reservar:

- Reservar con el link cerrado registra una reserva perdida.
- Si registrar la reserva perdida falla, reservar igual responde 409 con
  `BOOKING_CLOSED`.
