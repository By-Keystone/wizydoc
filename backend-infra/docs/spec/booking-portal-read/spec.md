# Ver el portal de reservas: la sede, sus médicos y sus horarios libres

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como segunda parte del portal de reservas.
- **Sigue a** `docs/spec/appointments-model/spec.md` (la spec 1): los horarios
  libres descuentan las citas que guarda.
- **Reemplaza en backend-infra** a tres rutas públicas del api de Railway que
  usa el portal (`/clinic/{clinicId}/create-appointment`):
  - `GET /clinic/{id}/location`, el nombre y la dirección de la sede;
  - `GET /clinic/{id}/doctors`, los médicos que reciben reservas;
  - `GET /doctor-profile/{id}/slots?from&to`, los horarios libres de un médico.
- Reservar (spec 3) y el estado del link con el tope del mes (spec 4) quedan
  fuera.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| La sede y sus médicos son dos rutas. | Una sola: `GET /api/booking/clinics/{clinicId}`. El portal siempre pide los dos. |
| El médico se identifica con su `doctorProfileId`. | Con su usuario: `doctorUserId`. |
| Las especialidades del médico tienen id. | Son su nombre, como las eligió en «Dónde atiendes». |
| Los horarios libres son de un perfil. | Son de un médico en una sede: `GET /api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots`. |
| Las reglas de los horarios libres. | Iguales. |

Las dos rutas son públicas: no piden sesión. Exigen la clave de API de
platform (`x-api-key`), como todas, porque las llama el servidor de platform y
nunca el navegador.

## `GET /api/booking/clinics/{clinicId}`

La sede y los médicos que reciben reservas en ella.

- **Un médico recibe reservas en la sede** si tiene ahí una membership directa
  `DOCTOR`, al menos una especialidad y su horario guardado en esa sede.
- **Su nombre público** es el nombre completo con su tratamiento delante
  (`Dra. Ana Pérez`), o sólo el nombre completo si no eligió tratamiento. El
  tratamiento nunca se deduce del nombre.
- Los médicos van ordenados por su nombre público. Sus especialidades, por
  orden alfabético.
- Sólo se expone lo que el paciente necesita: ni el correo ni el teléfono del
  médico, ni la cuenta ni la organización.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | La sede existe. | `{ "clinic": { "id", "name", "address" }, "doctors": [{ "id", "displayName", "specialties": ["…"] }] }`. `doctors` puede venir vacío. |
| 400 | `clinicId` no es un ULID. | `{ "message": "No encontramos este consultorio." }` |
| 403 | Sin clave de API válida (lo responde el gateway). | — |
| 404 | La sede no existe. | `{ "message": "No encontramos este consultorio." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar este consultorio. Intenta de nuevo." }` |

## `GET /api/booking/clinics/{clinicId}/doctors/{doctorUserId}/slots?from=AAAA-MM-DD&to=AAAA-MM-DD`

Los horarios libres de un médico en la sede, día por día. Las mismas reglas
que hoy:

- **El rango** son días de la sede, `from` y `to` incluidos:
  - `from` no puede ser posterior a `to`;
  - como mucho 31 días;
  - `from` no antes de 7 días atrás;
  - `to` no más allá de 366 días desde hoy.
- **Los bloques** salen del horario del médico en esa sede: de 30 minutos, de
  la hora de inicio de cada rango hasta que el siguiente bloque ya no cabe.
- **Se quitan:**
  - los bloques de un día anterior a hoy (el día viene vacío);
  - los de hoy que ya empezaron o empiezan en este minuto;
  - los que tiene tomados una cita del médico en esa sede que bloquea el
    horario (`PENDING`, `CONFIRMED` o `COMPLETED`).
- **Un médico que no recibe reservas en la sede** (sin membership `DOCTOR`,
  sin especialidad o sin horario) responde todos los días vacíos, como hoy: el
  portal no distingue «sin horarios» de «no atiende aquí».
- Todo en hora de pared de la sede (`America/Lima`), nunca la del servidor.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | La sede existe. | `{ "durationMinutes": 30, "days": { "AAAA-MM-DD": ["HH:mm", …] } }`, con un día por fecha del rango, en orden. |
| 400 | El rango no cumple sus reglas, o un id no es un ULID. | `{ "message": "…" }` con la regla que falló, en español. |
| 403 | Sin clave de API válida (lo responde el gateway). | — |
| 404 | La sede no existe. | `{ "message": "No encontramos este consultorio." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar los horarios. Intenta de nuevo." }` |

## Fuera de alcance

- Reservar (spec 3) y el estado del link: si la cuenta llegó al tope del mes y
  el contacto de la sede (spec 4).
- Los horarios libres para reprogramar (autogestión).
- Elegir otro médico de la misma especialidad cuando el elegido no tiene
  horarios.

## Criterios de aceptación

`GET /api/booking/clinics/{clinicId}`:

- Devuelve el nombre y la dirección de la sede.
- Un médico con membership `DOCTOR`, especialidad y horario en la sede aparece
  con su nombre público y sus especialidades.
- Un médico sin especialidad, o sin horario en esa sede, no aparece.
- Un administrador que no tiene membership `DOCTOR` en la sede no aparece.
- Sin tratamiento, el nombre público es sólo el nombre completo.
- La respuesta no incluye el correo ni el teléfono del médico.
- Una sede que no existe responde 404.

`GET …/slots`:

- Devuelve los bloques de 30 minutos del horario del médico para cada día del
  rango.
- Un bloque tomado por una cita `PENDING` no aparece.
- Un bloque de una cita `CANCELLED` sí aparece.
- Una cita del mismo médico en otra sede no quita el bloque.
- Los días anteriores a hoy vienen vacíos, y hoy no incluye los bloques que ya
  empezaron.
- Un médico que no recibe reservas en la sede responde todos los días vacíos.
- Un rango de más de 31 días, con `from` posterior a `to`, que empieza más de
  7 días atrás o termina más de 366 días adelante responde 400 con su regla.
- Un rango que cruza el fin de mes devuelve los días de los dos meses, en
  hora de Lima.
