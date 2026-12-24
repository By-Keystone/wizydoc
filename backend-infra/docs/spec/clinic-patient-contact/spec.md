# El «WhatsApp o teléfono para pacientes» de la sede

- **Por qué:** con `BACKEND=serverless`, Inicio de la sede esconde «Agregar
  número» porque backend-infra no guarda ese dato (platform,
  `docs/features/inicio-sede-uso-mes/plan.md`, D-4). Sin él, un paciente que
  encuentra el link cerrado por el tope no tiene a quién escribir.
- **Paridad:** hace lo mismo que el api de Railway,
  `PUT /clinic/:resourceId/patient-contact`, con las mismas reglas del número.
- **Ya lo leen:** el estado del link
  ([booking-closed-link](../booking-closed-link/spec.md)) y el aviso al dueño
  al llegar al tope ([booking-cap-emails](../booking-cap-emails/spec.md)) leen
  de la sede un `PatientContact` que hasta hoy nadie escribía. Pasan a leer
  `Phone` (ver «Datos»).

## Qué cambia

| Hoy | Después |
|---|---|
| Nadie escribe el número en la sede. | Un administrador lo guarda o lo quita. |
| `GET …/booking-usage` responde `patientContact: null` siempre. | Responde el número de la sede. |
| Con el link cerrado, el paciente ve el mensaje sin número. | Lo ve con el número, si la sede lo tiene. |

- **Datos:** un atributo opcional, `Phone`, en el ítem de la sede
  (`CLINIC#<id>`), que escribe `organizations`. No es un ítem ni un índice
  nuevo.
  - **Decidido por el humano el 23 de diciembre de 2026:** se llama `Phone`.
    Los lectores, que declaraban `PatientContact` sin que nadie lo escribiera,
    pasan a leer `Phone`.
  - Es el número de la sede, no de una persona: el que el consultorio elige
    para que sus pacientes lo contacten.
  - En la API el campo sigue siendo `patientContact`, como en platform.

## `PUT /api/clinics/{resourceId}/patient-contact`

`{ "patientContact": "987 654 321" }`, o `null` (o un texto vacío) para
quitarlo.

La policy exige sesión, correo confirmado, onboarding terminado y ser `ADMIN` de
la sede o de su organización, como en el api de Railway.

**El número se guarda normalizado, con +51:**
- un celular de 9 dígitos que empieza con 9;
- o un fijo con su código de ciudad, con o sin el 0 de adelante: en Lima, el 1
  y 7 dígitos; en provincia, un código de 2 dígitos que empieza con 4 a 8, y 6
  dígitos;
- se aceptan espacios, guiones, paréntesis y el `+51` o `51` de adelante;
- cualquier otro país, letra o largo es un error.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se guardó o se quitó. | `{ "patientContact": "+51987654321" }` o `{ "patientContact": null }` |
| 400 | El número no cumple las reglas, o falta `patientContact`. | `{ "message": "Escribe un celular de 9 dígitos que empiece con 9, o un fijo con su código de ciudad." }` |
| 403 | Es miembro de la sede, pero no `ADMIN`. | `{ "message": "No tienes permiso para hacer esto." }` |
| 404 | No es miembro de la sede. | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB. | `{ "message": "No pudimos guardar el número. Intenta de nuevo." }` |

## `GET /api/clinics/{resourceId}/booking-usage`

Igual que en [clinic-booking-usage](../clinic-booking-usage/spec.md), salvo que
`patientContact` es el número de la sede, o `null` si no lo tiene.

## Criterios de aceptación

- Un `ADMIN` de la sede guarda un celular escrito con espacios y se guarda
  `+51987654321`.
- Se aceptan un fijo de Lima, uno de provincia y uno con el 0 de adelante, con
  y sin `+51`.
- Un número de otro país, con letras o con otro largo responde 400 con su
  mensaje y no cambia nada.
- `null` o un texto vacío quitan el número.
- El administrador de la organización también puede guardarlo.
- Un `DOCTOR` de la sede recibe 403 y no cambia nada.
- Quien no es miembro de la sede recibe 404.
- Después de guardarlo, el uso del mes de la sede lo trae.
- Con el link cerrado por el tope, el estado del link trae el número guardado.

## Fuera de alcance

- Otros datos de la sede (nombre, dirección).
- Platform: va en su plan, después de esta spec.
