# Las especialidades del médico, de una lista fija

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»).
- **Por qué ahora:** es el paso 1 de la guía de primeros pasos de Inicio de la
  sede («Elige tu especialidad»), que lleva a «Mi perfil» › «Dónde atiendes».
- **Sigue a** `docs/spec/onboarding-by-subdomain/spec.md`, que guarda la
  especialidad que escribe el dueño en su membership `DOCTOR` de la sede, como
  texto libre.
- **Decidido por el humano el 19 de diciembre de 2026:** las especialidades
  salen de una **lista fija de WizyDoc**, no de un catálogo por organización
  ni de texto libre, para que buscar médicos por especialidad funcione en todas
  las cuentas y nadie tenga que mantener ni corregir nombres.

## Qué cambia

| Hoy | Con esta spec |
|---|---|
| **Api de Railway:** cada organización tiene su catálogo de especialidades, que crea y renombra su administrador. | Una sola lista para todas las cuentas, en el código de backend-infra. Nadie la edita desde la app. |
| **backend-infra:** el onboarding acepta cualquier texto como especialidad. | Igual por ahora: pasa a la lista en su propia spec (ver «Fuera de alcance»). |
| **backend-infra:** nadie puede leer ni cambiar las especialidades de un médico en una sede. | El médico las lee, y las cambia si es administrador de la organización. |

## La lista

Las 46 especialidades de la nomenclatura de CONAREME (Acuerdo
N° 059-CONAREME-2018-AG), escritas con tildes y en mayúscula sólo la inicial,
más **Medicina general**, para el médico cirujano sin especialidad:

Administración y gestión en salud · Adolescentología · Anatomía patológica ·
Anestesiología · Cardiología · Cirugía de cabeza y cuello · Cirugía de tórax y
cardiovascular · Cirugía general · Cirugía oncológica · Cirugía pediátrica ·
Cirugía plástica · Dermatología · Endocrinología · Gastroenterología ·
Genética médica · Geriatría · Ginecología y obstetricia · Hematología ·
Inmunología y alergia · Medicina de emergencias y desastres · Medicina de
enfermedades infecciosas y tropicales · Medicina del deporte · Medicina
familiar y comunitaria · Medicina física y de rehabilitación · Medicina
general · Medicina hiperbárica y subacuática · Medicina intensiva · Medicina
interna · Medicina legal · Medicina nuclear · Medicina ocupacional y del medio
ambiente · Medicina oncológica · Nefrología · Neonatología · Neumología ·
Neurocirugía · Neurología · Oftalmología · Ortopedia y traumatología ·
Otorrinolaringología · Patología clínica · Pediatría · Psiquiatría ·
Radiología · Radioterapia · Reumatología · Urología

- Se guarda y se compara por el nombre exacto de la lista.
- Agregar una especialidad es cambiar la lista en el código.
- **Sin «Otra»:** un médico cuya especialidad no está en la lista la pide a
  WizyDoc.

## `GET /api/specialties`

La lista, en orden alfabético: `{ "specialties": ["Adolescentología", …] }`.

- Ruta privada: exige la sesión y el correo confirmado, **no** el onboarding
  terminado (el formulario «Tu consultorio» la necesita). No exige ser miembro
  de nada.

## `GET /api/clinics/{resourceId}/doctors/me/specialties`

Las especialidades del usuario en esa sede y si puede cambiarlas:

```json
{ "specialties": ["Dermatología"], "canEdit": true }
```

- La `policy()` exige ser miembro de la sede. Además, tiene que atender ahí: una
  membership directa `DOCTOR` sobre la sede, como el horario.
- `specialties`: las de su membership, en el orden en que se guardaron; `[]` si
  no tiene ninguna (el administrador que queda como médico de una sede nueva).
- `canEdit`: `true` si es `ADMIN` de la organización de la sede. El médico
  invitado sólo a la sede las ve, pero no las cambia (PRODUCT.md, «El
  administrador también atiende»).

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Atiende en la sede. | Ver arriba. |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 403 | No atiende en la sede, o no terminó el onboarding. | `{ "message": "No tienes permiso para hacer esto." }`, o el del onboarding |
| 404 | No es miembro de la sede, o no existe. | `{ "message": "No encontramos lo que buscas." }` |

## `PUT /api/clinics/{resourceId}/doctors/me/specialties`

Reemplaza las especialidades del usuario en esa sede:
`{ "specialties": ["Dermatología", "Medicina general"] }`. Responde 200 con el
mismo cuerpo que el `GET`.

- Además de atender en la sede, tiene que ser `ADMIN` de su organización.
- `specialties`: de 1 a 5, cada una de la lista y sin repetir.
- **No se puede dejar sin especialidades,** como el horario no se vacía
  (decidido el 13 de diciembre de 2026).
- El cuerpo se revisa antes que la sesión y la sede, como al guardar el
  horario: un cuerpo inválido responde 400 aunque no haya permiso.
- El link de reservas usa las nuevas desde ese momento. Las citas ya
  reservadas conservan la especialidad con que se reservaron.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Se guardaron. | `{ "specialties", "canEdit": true }` |
| 400 | Ninguna, más de 5, repetidas o alguna fuera de la lista. | `{ "message": "Elige de 1 a 5 especialidades de la lista." }` |
| 401, 403 y 404 | Como el `GET`; 403 también si no es `ADMIN` de la organización. | Como el `GET`. |

## Fuera de alcance

- **Que el onboarding sólo acepte especialidades de la lista.** Platform hoy
  manda texto libre: si backend-infra lo rechazara antes de que «Tu
  consultorio» muestre la lista, nadie podría crear su consultorio. Primero
  platform usa `GET /api/specialties`, y después una spec cambia
  `POST /api/organizations` (AGENTS.md de la raíz: primero lo nuevo, después
  quien lo usa, al final lo viejo).
- Que un administrador cambie las especialidades de otro médico.
- Buscar médicos por especialidad.
- Pasar a la lista las especialidades del api de Railway: va con el corte.
  Una especialidad guardada antes de esta spec que no está en la lista se lee
  tal cual y se reemplaza al guardar.
- Conectar «Dónde atiendes», el onboarding y la guía en platform: va en su plan.

## Criterios de aceptación

- `GET /api/specialties` devuelve las 47 especialidades de la lista, en orden
  alfabético, también a quien no terminó el onboarding (que la necesitará en
  «Tu consultorio»).
- El dueño lee sus especialidades en su sede, con `canEdit: true`.
- El administrador que queda como médico de una sede sin especialidades lee
  `[]`.
- El médico invitado sólo a la sede lee las suyas con `canEdit: false`.
- Quien es miembro de la sede pero no atiende ahí recibe 403 al leer y al
  guardar.
- Quien no es miembro de la sede recibe 404.
- El administrador de la organización que atiende en la sede reemplaza sus
  especialidades, y el link de reservas lo muestra con las nuevas.
- El médico invitado sólo a la sede recibe 403 al guardar.
- Guardar ninguna, más de 5, repetidas o alguna fuera de la lista responde 400
  con su mensaje y no cambia nada.
- Una especialidad guardada antes, fuera de la lista, se lee tal cual.
