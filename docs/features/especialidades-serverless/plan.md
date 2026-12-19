# Plan: las especialidades de la lista fija en platform

- **Contrato:** `backend-infra/docs/spec/doctor-specialties/spec.md` (#226):
  `GET /api/specialties` y `GET`/`PUT
  /api/clinics/{resourceId}/doctors/me/specialties`.
- **Decidido por el humano el 19 de diciembre de 2026:** las especialidades
  salen de una lista fija de WizyDoc, sin «Otra», de 1 a 5 por sede, y sólo
  las cambia quien también es administrador de la organización.
- **Por qué ahora:** es el paso 1 de la guía de primeros pasos de Inicio de la
  sede. Después de este plan va la guía.
- Todo va detrás de `BACKEND=serverless`. Sin él, nada cambia.

## Hoy

- **[código]** «Tu consultorio» (`onboarding-form.tsx`) pide «Tu especialidad»
  en un campo de texto libre. backend-infra todavía lo acepta, pero va a
  exigir la lista (spec propia, después de este plan).
- **[código]** «Mi perfil» (`clinic/[clinicId]/me`) lee todo del api viejo
  (`usersApi.getMyProfile`) y con `serverless` muestra su error. Tiene tres
  tarjetas: «Tus datos», «Dónde atiendes» y «Contraseña».
- **[código]** «Dónde atiendes» elige las especialidades con
  `SpecialtyMultiSelect`, del catálogo de la organización, y deja crear una
  nueva si la organización lo permite (`allowCreate`).
- **[código]** backend-infra ya guarda «Tus datos» (`PUT /api/users/me`, que
  usa el onboarding), y `getMe` trae el nombre, el celular y el tratamiento.
  No tiene cambio de contraseña.

## Decisiones

**D-1. «Tu consultorio» elige la especialidad de la lista.**
- Con `serverless`, «Tu especialidad» pasa a un `<select>` nativo con las 47
  de `GET /api/specialties`, con el estilo de los demás campos y «Elige tu
  especialidad» como primera opción vacía. Sin mockup: es el mismo campo, con
  opciones en vez de texto.
- Si la lista no carga, el formulario muestra «No pudimos cargar las
  especialidades. Intenta de nuevo.» en lugar del campo.

**D-2. «Mi perfil» carga con `serverless`.**
- La cabecera y «Tus datos» salen de `getMe`, y «Guardar» usa
  `PUT /api/users/me`, como el paso de tus datos del onboarding.
- **«Contraseña» no se muestra:** backend-infra todavía no cambia la
  contraseña.

**D-3. «Dónde atiendes» usa la lista fija.**
- Las sedes donde atiende salen de las memberships (`attends`), y sus
  especialidades y `canEdit` de `GET …/doctors/me/specialties`, una lectura por
  sede.
- Las sedes con `canEdit` se editan con el mismo `SpecialtyMultiSelect`, con la
  lista fija como catálogo (cada especialidad usa su nombre como id) y sin
  «Crear». Las demás se ven en sólo lectura, como hoy.
- Guardar usa `PUT …/doctors/me/specialties` con los nombres. Los mensajes del
  backend (400, 403, 404) se muestran tal cual; sin sesión, al login.
- Sin sedes donde atiende, la tarjeta no se muestra.

## Fuera de alcance

- Que backend-infra exija la lista en el onboarding: spec propia, después de
  la parte 2.
- El cambio de contraseña con `serverless`.
- La guía de primeros pasos.

## Partes

| Parte | Qué entrega | Se verifica con | Tamaño |
| --- | --- | --- | --- |
| 1 | Este plan. | Lectura. | — |
| 2 | D-1: el selector en «Tu consultorio». | e2e de `serverless` contra el falso backend. | ~60 líneas |
| 3 | D-2 y D-3: «Mi perfil» con `serverless`. | e2e de `serverless` contra el falso backend. | ~250 líneas |

## Criterios de aceptación (propuesta, los confirma el product-manager)

Con `BACKEND=serverless`:

- [e2e] «Tu consultorio» muestra las especialidades de la lista y crea el
  consultorio con la elegida.
- [e2e] Sin elegir especialidad, «Tu consultorio» no se envía y lo dice.
- [e2e] El dueño ve «Mi perfil» con sus datos y su sede en «Dónde atiendes»,
  con su especialidad; la cambia por otras de la lista y al volver siguen ahí.
- [e2e] Un médico invitado sólo a la sede ve sus especialidades sin poder
  cambiarlas.
- [e2e] El dueño cambia sus datos en «Tus datos» y al volver siguen ahí.
- «Contraseña» no se muestra.
- Sin `serverless`, «Tu consultorio» y «Mi perfil» siguen como hoy.
