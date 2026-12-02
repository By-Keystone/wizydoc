# El celular del usuario acepta números de Sudamérica

- **Ticket:** WIZ-77, junto con el paso 1 del onboarding en platform
  (`docs/features/onboarding-por-pasos/plan.md`).
- **Cambia a la [spec del onboarding por subdominio](../onboarding-by-subdomain/spec.md):**
  `PUT /api/users/me` deja de aceptar sólo números de Perú. Esa spec, la del
  [onboarding](../onboarding/spec.md) y la del [registro](../sign-up/spec.md)
  no se editan.
- **Decidido por el humano el 2 de diciembre de 2026:**
  - el celular acepta números de los diez países de Sudamérica de habla
    hispana o portuguesa; Guyana y Surinam quedan fuera;
  - se valida con `libphonenumber-js`, que conoce las reglas de cada país, en
    vez de reglas escritas a mano.

## Qué cambia

| Hoy | Con esta spec |
|---|---|
| Sólo Perú: un celular de 9 dígitos que empieza con 9, o un fijo con su código de ciudad. | Perú, Colombia, Chile, Argentina, Ecuador, Bolivia, Paraguay, Uruguay, Venezuela y Brasil, con las reglas de cada país. |
| Un número con `+` de otro país responde 400. | Un número con `+` de uno de esos países se acepta. Uno de cualquier otro país responde 400. |
| Las reglas están escritas a mano en `phone.vo.ts`. | Las da `libphonenumber-js`, con sus metadatos reducidos (`min`). |

Lo que no cambia:
- **Sin `+`, el número es de Perú,** como hoy: `987654321` se guarda como
  `+51987654321`. Platform puede seguir mandando el número sin código.
- **Se guarda en formato internacional** (E.164, `+573001234567`), como hoy los
  de Perú. Los números ya guardados siguen siendo válidos.
- **La forma de la ruta:** `phone` sigue siendo un texto, y las respuestas no
  cambian.

## `PUT /api/users/me`: el campo `phone`

| Entrada | Responde |
|---|---|
| Vacío o sólo espacios | 400 «Escribe tu celular.» |
| Un número válido, celular o fijo, de uno de los diez países, con `+` y su código, o sin `+` si es de Perú | 200, con `phone` en formato internacional |
| Un número con el código de un país que no está en la lista | 400 «Por ahora sólo aceptamos números de Sudamérica.» |
| Un número que no es válido para su país, o con caracteres que no son de un teléfono | 400 «Revisa el número: no es válido para ese país.» |

- Se aceptan espacios, guiones y paréntesis, como hoy.
- Para Perú acepta lo mismo que hoy: celulares de 9 dígitos que empiezan con 9 y
  fijos con su código de ciudad, con o sin `+51` y con o sin el `0` delante.

## Fuera de alcance

- Otros países de América o del mundo.
- Saber si el número es celular o fijo: se aceptan los dos, como hoy.
- Platform: el selector de país del paso 1 va en su propio plan.

## Riesgos aceptados

- **Los metadatos `min` validan el largo y el formato, no el tipo de línea.**
  Bastan para que soporte pueda llamar; si un día hace falta distinguir
  celular de fijo, se pasa a los metadatos completos.
- **Una dependencia nueva**, aprobada por el humano el 2 de diciembre de 2026.

## Criterios de aceptación

- Un celular de cada uno de los diez países, con `+` y su código, se guarda en
  formato internacional.
- Un número de Perú sin `+`, celular o fijo, se guarda con `+51`, como hoy.
- Un número de un país que no está en la lista responde 400 con «Por ahora sólo
  aceptamos números de Sudamérica.» y no guarda nada.
- Un número con el largo equivocado para su país, o con letras, responde 400
  con «Revisa el número: no es válido para ese país.» y no guarda nada.
- Un celular vacío responde 400 con «Escribe tu celular.».
