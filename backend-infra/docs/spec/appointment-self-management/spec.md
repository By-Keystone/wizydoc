# Autogestión de la cita por link

- **Por qué:** con `BACKEND=serverless`, el correo de la reserva no trae
  «Gestionar mi cita» y el paciente no puede cancelar ni reprogramar. En los
  planes de pago es una función que se cobra (PRODUCT.md, «Política de
  cancelación»).
- **Paridad:** hace lo mismo que el api de Railway (`/appointment/manage/...`) y
  lo que muestra hoy la página `appointment/manage/[token]` de platform.
  - Las reglas son las de PRODUCT.md: 12 horas, un motivo de la lista,
    reprogramar una vez y sólo con el mismo médico.
  - El api viejo también deja pasar la cita a otro médico, pero la página
    nunca lo usa: queda fuera, como lo que hoy ve el paciente.
- **Qué cambia respecto del api viejo:**
  - **Al bajar a Gratis, el link deja de servir.** El api viejo sólo decidía
    al reservar si daba el link. PRODUCT.md dice que los links ya enviados
    dejan de funcionar al bajar a Gratis, y backend-infra lo cumple mirando el
    plan en cada pedido.
  - **El token va en el cuerpo, no en la ruta:** así no queda en los logs de
    acceso de API Gateway. La página de platform sigue en
    `/appointment/manage/<token>`.

## El link

- Al reservar en un plan de pago (Consultorio, Clínica o Red), la cita recibe
  un token y el correo de la reserva trae «Gestionar mi cita»:
  `<FRONTEND_URL>/appointment/manage/<token>`. En Gratis el correo sale sin el
  botón, como hoy.
- El token es `<id de la cita>.<32 bytes al azar>`. Se guarda sólo el SHA-256
  del secreto, en el ítem de la cita (`AccessSecretHash`).
- El link sirve mientras la cita no empezó y el plan de la cuenta incluya la
  autogestión. Si no, es «Este enlace ya no está disponible.».
- Cancelar o reprogramar no cambia el token: el mismo link sigue mostrando la
  cita.

## Rutas

Todas son públicas, con la clave de platform, y reciben `{ "token": "…" }` en
el cuerpo. Un token roto, de una cita que ya empezó o de una cuenta sin la
función responde siempre lo mismo:

| Código | Cuerpo |
|---|---|
| 404 | `{ "message": "Este enlace ya no está disponible.", "code": "NOT_FOUND" }` |

### `POST /api/booking/manage`: ver la cita

200 con lo que muestra la página:

```json
{
  "status": "PENDING",
  "patientName": "Luis",
  "specialty": "Pediatría",
  "doctorName": "Dra. Ana Pérez",
  "clinicName": "Sede Miraflores",
  "clinicAddress": "Av. Larco 123",
  "date": "2027-01-05",
  "time": "09:00",
  "durationMinutes": 30,
  "canCancel": true,
  "rescheduleBlockedBy": null
}
```

- `canCancel`: la cita está activa (`PENDING` o `CONFIRMED`) y faltan 12 horas
  o más.
- `rescheduleBlockedBy`: `"DEADLINE"` si faltan menos de 12 horas, `"LIMIT"` si
  ya se reprogramó una vez, o `null`.
- Del paciente va sólo el nombre de pila, como hoy.

### `POST /api/booking/manage/cancel`

`{ token, reason, expectedScheduledAt? }`. `reason` es uno de
`UNEXPECTED_EVENT`, `CANNOT_MAKE_IT`, `NO_LONGER_NEEDED`, `SEEN_ELSEWHERE` y
`BOOKED_BY_MISTAKE`. `expectedScheduledAt` es la hora de pared que el paciente
veía (`YYYY-MM-DDTHH:mm`).

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se canceló. | La cita, como en «ver». |
| 400 | Falta el motivo o no es de la lista. | `{ "message": "Indica el motivo de la cancelación." }` |
| 409 | Faltan menos de 12 horas. | `{ "message": "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.", "code": "CANCEL_NOT_ALLOWED" }` |
| 409 | La cita ya no está activa, o su hora no es `expectedScheduledAt`. | `{ "message": "Tu cita cambió mientras elegías. …", "code": "APPOINTMENT_CHANGED" }` |

- La cita pasa a `CANCELLED`, con el motivo y cuándo se canceló, y libera el
  horario.
- La reserva sigue contando en el tope del mes (PRODUCT.md).
- Se avisa por correo al paciente («Tu cita ha sido cancelada», con el link) y
  al médico (la fecha, la especialidad y el motivo, con el link a su panel).
  Si falla un correo, la cita queda cancelada igual y la respuesta es 200.

### `POST /api/booking/manage/slots`

`{ token, from, to }` (fechas `YYYY-MM-DD`). Los horarios libres del mismo
médico en la sede, como los del portal de reservas, sin los que empiezan en
menos de 12 horas.

### `POST /api/booking/manage/has-slots`

`{ token }` → `{ "hasSlots": true }`: si el médico tiene algún horario libre a
12 horas o más, dentro de los días que ofrece el portal.

Las dos responden 409 si la cita ya no se puede reprogramar, con el mismo
cuerpo que reprogramar.

### `POST /api/booking/manage/reschedule`

`{ token, scheduledAt, expectedScheduledAt? }`, en hora de pared.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se reprogramó. | La cita nueva, como en «ver». |
| 400 | `scheduledAt` no es una hora de pared. | `{ "message": "<primer error>" }` |
| 409 | Faltan menos de 12 horas para la cita. | `{ "message": "Ya no puedes cambiar esta cita desde este enlace porque faltan menos de 12 horas.", "code": "RESCHEDULE_NOT_ALLOWED" }` |
| 409 | Ya se reprogramó una vez. | `{ "message": "Esta cita ya se reprogramó una vez y no se puede volver a reprogramar. …", "code": "RESCHEDULE_NOT_ALLOWED" }` |
| 409 | La cita cambió (como en cancelar). | `APPOINTMENT_CHANGED` |
| 409 | El horario nuevo no está libre, empieza en menos de 12 horas o está fuera de los días que ofrece el portal. | `{ "message": "Otro paciente acaba de tomar el horario del <día>, <hora>. Elige otro.", "code": "SLOT_TAKEN" }` |

- En una transacción: libera el horario anterior, toma el nuevo y mueve la
  cita, con la cuenta de reprogramaciones en 1.
- No cuenta otra vez en el tope del mes.
- Se avisa por correo al paciente y al médico, con la hora anterior y la nueva.
  Si falla un correo, la cita queda reprogramada igual.

## Datos

Sin ítems ni índices nuevos. El ítem de la cita suma atributos:

| Atributo | Qué guarda |
|---|---|
| `AccessSecretHash` | El SHA-256 del secreto del link. Sólo en planes de pago. |
| `CancelledAt`, `CancellationReason` | Cuándo y por qué se canceló. |
| `RescheduleCount` | Cuántas veces se reprogramó (0 o 1). |

## Seguridad

- El token tiene 256 bits al azar; sólo se compara su hash.
- El token y los datos del paciente nunca van a los logs.
- Las rutas se limitan por IP: 30 pedidos por minuto, como el resto del portal.

## Criterios de aceptación

El link:
- Al reservar en un plan de pago, el correo trae «Gestionar mi cita» con el
  link; en Gratis, no.
- Con el link se ve la cita, con `canCancel` y `rescheduleBlockedBy`.
- Un token inventado, el de una cita que ya empezó o el de una cuenta que bajó
  a Gratis responden 404 «Este enlace ya no está disponible.».

Cancelar:
- A 12 horas o más, con un motivo de la lista, cancela, libera el horario y
  responde la cita cancelada.
- Sin motivo, o con uno que no es de la lista, responde 400.
- A menos de 12 horas responde 409 y no cancela.
- Una cita ya cancelada, o con otra hora que `expectedScheduledAt`, responde
  409 `APPOINTMENT_CHANGED`.
- Avisa al paciente y al médico, con el motivo; si falla un correo, responde
  igual 200.

Reprogramar:
- A un horario libre del mismo médico, a 12 horas o más, mueve la cita, libera
  el horario anterior y toma el nuevo.
- Una segunda vez responde 409 `RESCHEDULE_NOT_ALLOWED`.
- A menos de 12 horas de la cita responde 409 y no cambia nada.
- Un horario tomado, a menos de 12 horas o fuera de los días del portal
  responde 409 `SLOT_TAKEN`.
- No suma una reserva al mes.
- Avisa al paciente y al médico.

Los horarios:
- `slots` devuelve los horarios libres del médico sin los de menos de 12
  horas.
- `has-slots` dice si queda alguno.

## Fuera de alcance

- Pasar la cita a otro médico.
- Cancelar o mover citas desde el panel.
- Platform: va en su plan, después de esta spec.

## Partes

1. Esta spec.
2. El link: el token al reservar, «Gestionar mi cita» en el correo y «ver».
3. Cancelar, con sus correos.
4. Reprogramar, los horarios y sus correos.
5. Platform.
