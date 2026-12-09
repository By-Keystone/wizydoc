# Inicio de la organización: cuántas sedes y cuántos médicos tiene

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), junto con la migración de Inicio de la organización en platform.
- **Reemplaza en backend-infra** a dos rutas del api de Railway que usa Inicio
  de la organización (`/account/{accountId}/organization/{id}/dashboard`):
  `GET /organization/{id}/metrics/clinic-count` y
  `GET /organization/{id}/metrics/doctor-count`.
- Una sola ruta con los dos números: la pantalla los pide siempre juntos.
- **Decidido por el humano el 9 de diciembre de 2026:** Inicio de la
  organización va antes que el de la sede, que depende de citas, booking y uso
  del mes.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| Dos rutas, una por número. | `GET /api/organizations/{resourceId}/summary`, con los dos. |
| Sedes: las sedes de la organización. | Igual. |
| Médicos: los perfiles de médico de las sedes de la organización que tienen horario. Quien atiende en dos sedes cuenta dos veces. | Las personas que atienden en alguna sede de la organización y tienen horario ahí. Quien atiende en dos sedes cuenta una vez. |

## `GET /api/organizations/{resourceId}/summary`

Cuántas sedes y cuántos médicos tiene la organización. Lo ve sólo su
administrador, en las tarjetas «Médicos» y «Sedes» de Inicio.

- Ruta privada: exige la sesión, el correo confirmado y el onboarding
  terminado.
- La `policy()` exige ser miembro de la organización con rol `ADMIN`.
- **Sedes:** las sedes de la organización.
- **Médicos:** las personas con una membership directa `DOCTOR` en alguna sede
  de la organización y un horario guardado en esa misma sede. Un horario
  siempre tiene al menos un bloque, así que tener horario es tener horas para
  el booking.
  - El dueño que terminó el onboarding cuenta si guardó su horario; si eligió
    «Lo hago después», no.
  - Quien atiende en dos sedes de la organización cuenta una vez.
  - Un administrador que no atiende no cuenta, aunque herede el rol en las
    sedes.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre que pueda verlo. | `{ "clinicCount", "doctorCount" }`, enteros de 0 en adelante. |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 403 | Es miembro de la organización sin rol `ADMIN`, o le falta terminar el onboarding (lo responde la policy). | `{ "message": "No tienes permiso para hacer esto." }`, o el del onboarding |
| 404 | No es miembro de la organización, o no existe (lo responde la policy). | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos cargar el resumen de tu organización. Intenta de nuevo." }` |

## Fuera de alcance

- Inicio de la sede: sus médicos, el estado del link, el uso del mes, las
  métricas y las citas de hoy.
- Cualquier otra métrica de la organización.
- Quitar a un miembro o un horario: hoy backend-infra no tiene cómo. Cuando
  exista, quien lo implemente decide si esta cuenta cambia.

## Criterios de aceptación

- El administrador de una organización con dos sedes recibe dos sedes.
- Una organización sin sedes responde cero sedes y cero médicos.
- Un médico con horario en una sede de la organización cuenta como un médico.
- Un médico con horario en dos sedes de la organización cuenta una vez.
- Quien atiende en una sede sin haber guardado horario no cuenta.
- Un administrador de la organización sin membership `DOCTOR` en sus sedes no
  cuenta.
- Un horario en una sede de otra organización no cuenta.
- Un miembro de la organización que no es `ADMIN` recibe 403.
- Quien no es miembro de la organización recibe 404.
- Si falla la lectura, responde 500 con su mensaje.
