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
  - las reservas perdidas se guardan sin contador y se borran solas a los 32
    días, porque sólo se muestran las del mes en curso (lo que recuerda al
    visitante, a los dos días);
  - **se cuentan personas, no visitas:** el mismo visitante cuenta una sola
    vez al día por sede, con un tope de 500 por sede al día sólo contra el
    abuso. Un tope de 50 por visitas, como hoy, cortaba el número en silencio y
    el administrador podía creer que era real.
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
| Cada visita al link cerrado cuenta, hasta 50 por sede al día: las recargas suman y el número se corta. | Cuenta cada visitante una vez al día por sede, hasta 500 por sede al día. |
| La ruta no recibe nada. | Recibe `visitorId`: un identificador anónimo que platform guarda en el navegador del visitante. |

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

Pública, con la clave de API. La llama platform cuando un paciente ve el link
cerrado:

```json
{ "visitorId": "<identificador anónimo del navegador>" }
```

- **`visitorId`** es un valor al azar que platform crea la primera vez y
  guarda en una cookie del navegador. No dice quién es el visitante: sólo
  permite reconocer que es el mismo. De 16 a 64 letras, números, `-` o `_`.

Registra una reserva perdida sólo si:

- el link está cerrado;
- la sede tiene al menos un médico que recibe reservas (spec 2): sin médicos,
  el paciente no habría podido reservar igual;
- ese visitante no se contó ya ese día de Lima en esa sede: recargar la página
  no suma;
- la sede lleva menos de 500 reservas perdidas ese día de Lima. Es un tope
  contra el abuso (un script que cambia de `visitorId` en cada pedido), muy
  por encima de lo que recibe un consultorio real. Puede pasarse un poco con
  pedidos que llegan exactamente a la vez; lo cierra el límite por IP
  (WIZ-44).

En cualquier otro caso no registra nada y responde igual, para que la ruta no
diga nada del estado de la cuenta.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 204 | La sede existe, registre o no. | — |
| 400 | `clinicId` no es un ULID. | `{ "message": "No encontramos este consultorio." }` |
| 400 | Falta `visitorId` o no cumple su forma. | `{ "message": "La solicitud no es válida." }` |
| 404 | La sede no existe. | `{ "message": "No encontramos este consultorio." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos registrar la visita. Intenta de nuevo." }` |

## Reservar con el link cerrado

`POST /api/booking/appointments` (spec 3) acepta además un `visitorId`
opcional, con la misma forma. Cuando responde `BOOKING_CLOSED` y trae
`visitorId`, también registra una reserva perdida, con las mismas reglas: si
ese visitante ya se contó ese día, no suma. Sin `visitorId`, o con uno que no
cumple su forma, no registra nada: sólo sirve para contar, así que uno mal
formado no bloquea la reserva.
Si registrarla falla, la respuesta al paciente no cambia.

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
- El mismo visitante vuelve el mismo día y no suma otra reserva perdida; al
  día siguiente sí suma.
- Dos visitantes distintos el mismo día suman dos.
- Con 500 reservas perdidas ese día en la sede, no registra la 501 y responde
  204; otra sede de la misma cuenta sí registra la suya.
- Sin `visitorId`, o con uno que no cumple su forma, responde 400.
- La reserva perdida se guarda en la cuenta y el mes de Lima de la visita.
- Una sede que no existe responde 404.

Reservar:

- Reservar con el link cerrado y un `visitorId` registra una reserva perdida;
  sin `visitorId`, no registra nada.
- Un `visitorId` mal formado no bloquea la reserva y, con el link cerrado, no
  registra nada.
- Si registrar la reserva perdida falla, reservar igual responde 409 con
  `BOOKING_CLOSED`.
