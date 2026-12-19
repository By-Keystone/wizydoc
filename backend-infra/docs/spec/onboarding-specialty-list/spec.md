# El onboarding sólo acepta especialidades de la lista

- **Cambia:** `POST /api/organizations` («Tu consultorio», en
  [onboarding-by-subdomain](../onboarding-by-subdomain/spec.md)).
- **Por qué:** [doctor-specialties](../doctor-specialties/spec.md) dejó las
  especialidades en una lista fija para que buscar médicos por especialidad
  funcione. «Dónde atiendes» ya la exige; el onboarding quedó fuera de alcance
  porque platform mandaba texto libre.
- **Por qué ahora:** desde #228, «Tu consultorio» elige la especialidad de
  `GET /api/specialties` con `BACKEND=serverless`. Ya nadie manda texto libre
  desde la app, así que el backend puede cerrar la puerta (AGENTS.md de la raíz:
  primero lo nuevo, después quien lo usa, al final lo viejo).

## Hoy y después

| Hoy | Después |
|---|---|
| `specialty` acepta cualquier texto de 1 a 100 caracteres. Quien llama a la API sin pasar por la app puede guardar «pediatria» o «Pediatra». | `specialty` tiene que ser una de las especialidades de `GET /api/specialties`, con su nombre exacto. |

## `specialty` en `POST /api/organizations`

- Se recortan los espacios de los bordes, como hoy, y el resultado tiene que
  ser un nombre de la lista, igual a como lo devuelve `GET /api/specialties`
  (con tildes y mayúsculas).
- La membership `DOCTOR` de la sede guarda ese nombre en `Specialties`, como
  hoy.
- Los demás campos, las demás respuestas y el pedido repetido no cambian.

| Código | Cuándo | Cuerpo |
|---|---|---|
| 400 | Falta `specialty` o queda vacía. | `{ "message": "Elige tu especialidad." }` |
| 400 | `specialty` no está en la lista. | `{ "message": "Elige tu especialidad de la lista." }` |

`POST /api/accounts/me/organizations` no lleva especialidad y no cambia.

## Criterios de aceptación

- Con una especialidad de la lista, crea el consultorio como hoy y la
  membership `DOCTOR` guarda ese nombre.
- Con espacios en los bordes, recorta y la acepta.
- Con un texto que no está en la lista («Pediatra», «pediatría», «Otra»)
  responde 400 «Elige tu especialidad de la lista.» y no crea nada.
- Sin especialidad o vacía, responde 400 «Elige tu especialidad.» y no crea
  nada.
- Las 47 especialidades de la lista se aceptan.

## Fuera de alcance

- Las especialidades guardadas antes de este cambio que no están en la lista:
  se siguen leyendo como están, y quien es administrador las cambia en «Dónde
  atiendes» (como dice doctor-specialties).
- Pasar a la lista las especialidades del api de Railway: va con el corte.
