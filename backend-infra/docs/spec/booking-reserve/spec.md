# Reservar una cita desde el portal

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como tercera parte del portal de reservas.
- **Sigue a** `docs/spec/appointments-model/spec.md` (spec 1, «reservar») y a
  `docs/spec/booking-portal-read/spec.md` (spec 2, los médicos y los horarios
  libres).
- **Reemplaza en backend-infra** a `POST /appointment` del api de Railway.
- **Quedan para la spec 4:** el contacto de la sede cuando el link está
  cerrado, registrar la reserva perdida y los avisos al dueño al 80 % y al
  100 % del tope.
- **Queda para la spec de autogestión:** el link «Gestionar mi cita» del
  correo.
- **Decidido por el humano el 9 de diciembre de 2026:**
  - el teléfono del paciente se valida con `libphonenumber-js`, para
    cualquier país;
  - **por ahora sin límite por IP** (WIZ-44) y sin impedir que un paciente
    con una cita pendiente reserve otra. PRODUCT.md («Riesgos conocidos») pide
    el límite por IP antes de reactivar el cobro con Culqi: queda pendiente
    para entonces.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| `POST /appointment` | `POST /api/booking/appointments` |
| El médico es un `doctorProfileId`. | Es `doctorUserId`, en la sede `clinicId`. |
| La hora llega como `scheduledAt` (`AAAA-MM-DDTHH:mm`) y trae `durationMinutes`. | Llegan `date` y `time` por separado. La duración no se pide: siempre es 30. |
| El teléfono sólo se revisa por su forma: `+` y de 7 a 15 dígitos. | Se valida con `libphonenumber-js`: un número que existe, de cualquier país. |
| El correo de confirmación sale al correo y con el nombre de la ficha, si ya existía. | Sale al correo y con el nombre que escribió quien reserva. |
| En los planes de pago, el correo trae «Gestionar mi cita». | Por ahora sin ese botón, hasta migrar la autogestión. |
| Responde 200 con `{ message }`. | Responde 201 con `{ message }`. |

## El tope del plan

El tope de citas al mes sale del plan de la cuenta, que se lee en el servidor
(PRODUCT.md, «Planes»):

| Plan | Citas al mes |
|---|---|
| Gratis | 10 |
| Consultorio | 150 |
| Clínica | 600 |
| Red | Sin tope |

## `POST /api/booking/appointments`

Pública: no pide sesión, sí la clave de API de platform, que la llama desde su
servidor.

```json
{
  "clinicId": "<ULID>",
  "doctorUserId": "<ULID>",
  "specialty": "Pediatría",
  "date": "2026-12-15",
  "time": "09:00",
  "patient": {
    "name": "Lucía",
    "lastName": "Torres",
    "documentType": "DNI",
    "documentNumber": "12345678",
    "phone": "+51987654321",
    "email": "lucia@example.com",
    "birthDate": "1990-05-04"
  }
}
```

**Validación de la entrada**, con los mensajes de hoy, que el paciente ve en el
formulario:

| Campo | Regla | Mensaje |
|---|---|---|
| `patient.name` | Se recortan los espacios. De 1 a 80 caracteres. | «Escribe tu nombre» / «Tu nombre es demasiado largo» |
| `patient.lastName` | Igual. | «Escribe tu apellido» / «Tu apellido es demasiado largo» |
| `patient.phone` | Con el código de país (`+…`) y un número válido para ese país según `libphonenumber-js`, de cualquier país. Se guarda en formato E.164. | «Revisa tu número de teléfono» |
| `patient.email` | Un correo de hasta 254 caracteres. | «Correo inválido» |
| `patient.documentType` | `DNI`, `CE` o `PASSPORT`. | «El tipo de documento no es válido» |
| `patient.documentNumber` | Sin espacios, puntos ni guiones, en mayúsculas. De 1 a 20 caracteres, para cualquier tipo. | «El número de documento no es válido» |
| `patient.birthDate` | Una fecha que existe, no posterior a hoy. | «Revisa tu fecha de nacimiento» |
| `date` y `time` | Una hora de la sede que existe (`AAAA-MM-DD` y `HH:mm`). | «Ese horario ya no está disponible. Vuelve atrás y elige otro.» |
| `clinicId`, `doctorUserId` | ULID. | «Ese médico o especialidad ya no está disponible en esta sede. Recarga la página y vuelve a elegirlos.» |

El teléfono validado por país y la fecha de nacimiento no posterior a hoy son
nuevos. El número de documento queda libre, como hoy: validar un DNI por su
forma no dice si es real, y eso pide un servicio que lo verifique (decidido por
el humano el 9 de diciembre de 2026).

**Después de validar, en este orden:**

1. **La sede y el médico:** la sede existe y el médico recibe reservas en ella
   con esa especialidad (membership directa `DOCTOR`, la especialidad entre las
   suyas, horario en la sede y nombre guardado, como en la spec 2).
2. **El horario:** está entre los horarios libres del médico en esa fecha, con
   las reglas de la spec 2.
3. **Reservar** (spec 1), con la cuenta y la organización de la sede y el tope
   del plan de la cuenta, leídos en el servidor. Nunca salen del cuerpo del
   pedido.
4. **El correo de confirmación** al correo que escribió quien reserva, con:
   - el nombre que escribió;
   - el médico, con su nombre público;
   - la especialidad;
   - la sede, con su dirección;
   - la fecha y la hora en hora de Lima.

   Si el correo falla, la cita igual queda creada y la respuesta es 201: un
   error haría que el paciente reintente y choque con su propia reserva.

**Nada de la respuesta ni del correo dice si la ficha ya existía:** quien
prueba documentos al azar no puede saber quién es paciente del consultorio.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 201 | Se reservó. | `{ "message": "Cita creada con éxito" }` |
| 400 | La entrada no cumple sus reglas. | `{ "message": "…" }`, el de la primera regla que falló. |
| 403 | Sin clave de API válida (lo responde el gateway). | — |
| 404 | La sede no existe, o el médico no recibe reservas en ella con esa especialidad. | `{ "message": "Ese médico o especialidad ya no está disponible en esta sede. Recarga la página y vuelve a elegirlos." }` |
| 409 | El horario no está libre, o lo tomó otra reserva. | `{ "message": "Ese horario ya no está disponible. Vuelve atrás y elige otro." }` |
| 409 | La cuenta llegó al tope del mes. | `{ "message": "Este consultorio no está recibiendo reservas en línea por ahora", "code": "BOOKING_CLOSED" }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos reservar tu cita. Intenta de nuevo." }` |

## Fuera de alcance

- El contacto de la sede, la reserva perdida y los avisos al dueño (spec 4).
- «Gestionar mi cita»: cancelar y reprogramar (autogestión).
- Reservar desde el panel.
- Avisar al médico de la cita nueva: hoy tampoco se avisa.
- El límite por IP (WIZ-44) y no dejar reservar a quien ya tiene una cita
  pendiente.
- Verificar que un DNI exista, con un servicio externo.

## Criterios de aceptación

- Una reserva válida responde 201, crea la cita `PENDING` y manda el correo de
  confirmación al correo que se escribió.
- El correo lleva el nombre escrito, el médico con su nombre público, la
  especialidad, la sede con su dirección y la fecha y la hora de Lima.
- Con un documento que ya tiene ficha en la cuenta, el correo y la respuesta
  usan lo que se escribió, no los datos de la ficha.
- La cuenta y la organización de la cita son las de la sede, aunque el cuerpo
  traiga otras.
- Cada regla de la entrada responde 400 con su mensaje.
- Un teléfono que no existe para su país responde 400, y uno válido de
  Argentina se acepta y se guarda en formato E.164.
- Una fecha de nacimiento posterior a hoy responde 400.
- Un médico que no atiende esa especialidad en la sede responde 404.
- Una sede que no existe responde 404.
- Un horario que no está entre los libres del médico responde 409.
- Un horario que otra reserva tomó antes responde 409.
- Con la cuenta en el tope de su plan, responde 409 con `BOOKING_CLOSED` y no
  crea nada.
- Una cuenta en el plan Red reserva aunque haya pasado las 600 citas del mes.
- Si el correo falla, la cita queda creada y responde 201.
