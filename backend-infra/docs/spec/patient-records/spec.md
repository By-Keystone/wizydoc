# Pacientes: la lista, la búsqueda y la ficha

- **Por qué:** con `BACKEND=serverless`, platform todavía no tiene las páginas
  de pacientes de la sede ni de la organización.
- **Paridad:** las rutas hacen lo mismo que las del api de Railway
  (`api/src/routes/patient/index.ts`): `GET /patients/in/:resourceId`,
  `POST …/search`, `GET …/:patientId` y `PATCH …/:patientId`. Los ids son ULID
  en lugar de uuid.
- **Datos:** sin ítems ni índices nuevos. La ficha es el ítem `PATIENT#<id>`
  que ya crea la reserva; los datos que hoy no guarda (sexo, contacto de
  emergencia, aseguradora y los de salud) son atributos nuevos de ese ítem.
  Las citas de una sede están en GSI1 bajo `CLINIC#<id>`, las de un paciente en
  GSI2 bajo `PATIENT#<id>` y las sedes de una organización en GSI1 bajo
  `ORGANIZATION#<id>`.
- **Dueño:** el subdominio `appointments`, que ya escribe la ficha al reservar.

## Quién ve qué

- **La ficha es del consultorio** (PRODUCT.md, «Principios»): cualquier miembro
  de la sede, con cualquier rol, ve a todos sus pacientes, no sólo los suyos.
- **Pacientes de una sede:** los que tienen al menos una cita en ella. **De
  una organización:** los que tienen al menos una cita en alguna de sus sedes.
- **El historial y las métricas** cuentan las citas de todas las sedes de la
  organización, nunca las de otra organización de la cuenta.
- **La ficha es una por cuenta:** editarla desde una organización la cambia
  también en las demás de la cuenta.
- **Sólo en los planes de pago** (Consultorio, Clínica y Red). En Gratis todas
  las rutas responden 402 «Tu plan no incluye la ficha del paciente.», y
  platform muestra la mejora de plan. El plan se revisa en cada pedido: al
  bajar a Gratis la ficha deja de verse, también en solo lectura.
- Sin membership en la sede u organización, 404 «No encontramos lo que
  buscas.», como el resto de las rutas privadas. Un paciente que no es del
  alcance, también 404.

## Rutas

Privadas, con sesión, onboarding terminado y membership en el recurso. Cada
una existe para la sede (`/api/clinics/{clinicId}/patients…`) y para la
organización (`/api/organizations/{organizationId}/patients…`).

### `GET …/patients?limit=20&from=<patientId>`

La lista, de la ficha más nueva a la más antigua (el ULID del paciente).
`limit` de 1 a 100, 20 por defecto; `from` es el `nextFrom` de la página
anterior.

```json
{
  "data": [
    {
      "id": "01JF…",
      "name": "Lucía",
      "lastName": "Torres",
      "email": "lucia@example.com",
      "phone": "+51987654321",
      "documentType": "DNI",
      "documentNumber": "12345678",
      "birthDate": "1990-05-04",
      "totalAppointments": 3,
      "completedCount": 1,
      "noShowCount": 0,
      "firstVisitAt": "2026-10-02T14:00:00.000Z",
      "lastVisitAt": "2026-10-02T14:00:00.000Z",
      "nextAppointmentAt": "2026-12-28T15:00:00.000Z"
    }
  ],
  "hasMore": true,
  "nextFrom": "01JE…"
}
```

**Métricas**, como en Railway, con las citas de la organización:
- `totalAppointments`: todas, en cualquier estado.
- `completedCount`, `firstVisitAt` y `lastVisitAt`: sólo las atendidas
  (`COMPLETED`). Mientras no existan los estados de cita, son 0 y `null`.
- `noShowCount`: las `NO_SHOW`.
- `nextAppointmentAt`: la próxima `PENDING` o `CONFIRMED` que todavía no
  empezó.

### `POST …/patients/search`

`{ "search": "lucia 1234", "limit": 20, "from": "01JF…" }`: el término va en
el cuerpo para que no quede en los logs de acceso. Responde como la lista.

- El término se recorta y sus espacios se juntan. Tiene de 2 a 80 caracteres
  sin contar espacios: si no, 400 «Escribe al menos 2 letras o números» o «La
  búsqueda admite hasta 80 caracteres».
- Sin distinguir mayúsculas ni tildes.
- **Sólo números** (sin espacios, puntos, guiones, paréntesis ni `+`): busca
  esos dígitos dentro del teléfono o del documento.
- **Si no, por palabras:** cada palabra tiene que aparecer en el nombre, el
  apellido o el documento; una palabra de sólo números, también en el
  teléfono.

### `GET …/patients/{patientId}`

```json
{
  "data": {
    "patient": {
      "id": "01JF…", "name": "Lucía", "lastName": "Torres",
      "email": "lucia@example.com", "phone": "+51987654321",
      "documentType": "DNI", "documentNumber": "12345678",
      "birthDate": "1990-05-04", "sex": null, "emergencyContact": null,
      "insurer": null, "bloodType": null, "allergies": [],
      "background": null, "medications": null,
      "allergiesReviewedAt": null,
      "updatedAt": "2026-12-20T15:00:00.000Z", "updatedBy": null
    },
    "history": [
      {
        "id": "01JG…", "scheduledAt": "2026-12-28T15:00:00.000Z",
        "status": "PENDING", "specialty": "Pediatría",
        "durationMinutes": 30, "clinicName": "Sede Miraflores",
        "doctorName": "Dra. Ana Rojas"
      }
    ],
    "metrics": { "totalAppointments": 3, "…": "como en la lista" }
  }
}
```

- `history`: las citas de la organización, de la más nueva a la más antigua,
  con el nombre del médico con su tratamiento.
- `updatedAt` es la última edición, o la creación si nunca se editó.
  `updatedBy` es el usuario que la editó, o `null`.

### `PATCH …/patients/{patientId}`

Cambia sólo los campos que llegan. Responde 204.

| Campo | Regla |
|---|---|
| `name`, `lastName`, `phone` | Texto no vacío. |
| `email` | Un correo. |
| `birthDate` | `AAAA-MM-DD` o `null`. |
| `sex`, `emergencyContact`, `insurer` | Texto o `null`. |
| `bloodType`, `background`, `medications` | Texto o `null`. Datos de salud. |
| `allergies` | Lista de textos no vacíos. Datos de salud. |
| `allergiesReviewed` | La casilla «sin alergias conocidas». Datos de salud. |

- El documento no se cambia: identifica la ficha en la cuenta.
- **Los datos de salud** los cambian sólo `ADMIN` y `DOCTOR` (el rol de la
  policy, el mayor entre el directo y el heredado). Otro rol, 403 «Solo el
  personal sanitario puede editar los datos de salud», sin cambiar nada.
- **`allergiesReviewedAt`**, como en Railway: marcar la casilla o anotar una
  alergia lo sella con la fecha (y se queda la primera); desmarcarla sin
  alergias lo borra.
- Guarda `UpdatedAt` y `UpdatedBy` con el usuario de la sesión.
- Un campo inválido, 400 con su mensaje en español.

## Fuera de alcance

- Los datos básicos del paciente en Gratis (PRODUCT.md, «No existe todavía»):
  hoy toda la ficha es de pago, como en Railway.
- Crear o borrar fichas desde el panel; importar y exportar.
- Cambiar el documento.

## Criterios de aceptación

- Un miembro de la sede, con cualquier rol, ve a los pacientes que tienen una
  cita en ella, de la ficha más nueva a la más antigua, por páginas.
- Un miembro de la organización ve a los pacientes con una cita en cualquiera
  de sus sedes.
- Las métricas de la lista y de la ficha cuentan sólo las citas de la
  organización.
- La búsqueda encuentra por nombre, apellido o documento sin importar tildes
  ni mayúsculas, y por los dígitos del teléfono o del documento.
- Un término de menos de 2 o más de 80 caracteres responde 400.
- La ficha trae los datos del paciente, su historial en las sedes de la
  organización y sus métricas.
- Un paciente sin citas en la sede u organización responde 404.
- En Gratis, todas las rutas responden 402.
- Sin membership en el recurso, 404.
- Un administrador o médico edita los datos básicos y los de salud; otro rol
  sólo los básicos, y con datos de salud recibe 403 sin cambiar nada.
- Marcar «sin alergias conocidas» o anotar una alergia sella la revisión;
  desmarcarla sin alergias la borra.
- Editar guarda quién y cuándo.
