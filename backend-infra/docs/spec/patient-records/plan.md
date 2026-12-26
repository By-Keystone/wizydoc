# Plan: pacientes

Cómo se implementa [la spec](./spec.md), en `appointments`, que ya escribe la
ficha al reservar. Este plan cubre la parte 2 (la lista y la búsqueda); la
ficha y la edición suman su sección cuando lleguen.

## El alcance

`PatientScope`: la cuenta, la organización y las sedes cuyas citas cuentan.
- **Sede:** la sede, leída por su id (`findClinic`); su `AccountId` tiene que
  ser el de la membership. La organización es la de la sede.
- **Organización:** sus sedes, en GSI1 bajo `ORG#<id>` (`organizationPk`; la
  spec dice `ORGANIZATION#<id>`, pero la clave es la de `keys.ts`), con
  `ItemType = CLINIC`. El ítem lo escribe `organizations`: `appointments`
  declara su propio esquema (`OrganizationClinicItem`, con `Id`, `AccountId` y
  `OrganizationId`) y lo prueba en `contracts.test.ts`.

La cuenta siempre es la de la membership que resolvió la policy, nunca un
dato del pedido.

## Los pacientes del alcance

Sin ítems nuevos: la ficha ya está en GSI1 bajo `ACCOUNT#<cuenta>` con
`GSI1SK = PATIENT#<ulid>`, y las citas de cada paciente en GSI2 bajo
`PATIENT#<id>`.

1. **Las fichas de la cuenta,** de la más nueva a la más antigua: GSI1 con
   `ScanIndexForward: false`, de a 50, sólo los datos de la lista. Con `from`,
   `BETWEEN PATIENT# AND PATIENT#<from>` sin la de `from`. Bajo la misma
   partición está la organización: se acota al prefijo y se revisa `ItemType`.
   La partición es la de la cuenta de la membership, así que una ficha de otra
   cuenta no puede aparecer.
2. **La búsqueda** filtra cada ficha en memoria (`domain/patient-search.ts`),
   con las reglas de la spec. Sin un atributo de texto para buscar: AGENTS.md
   no permite copiar datos que se pueden calcular.
3. **El alcance y las métricas, de una sola lectura:** de a 25 fichas, las
   citas de cada paciente en GSI2, en paralelo. Es del alcance si alguna es de
   una sede del alcance; sus métricas cuentan las de la organización
   (`domain/patient-metrics.ts`, como en Railway).
4. **Para** al juntar `limit + 1`, para saber si hay más. La primera tanda es
   de justo lo que falta; las siguientes, de 25.
5. **Un tope por pedido:** 500 fichas leídas o 200 lecturas de citas. Al
   llegar, la página sale como esté, con `hasMore` y la última ficha revisada
   como `nextFrom`: la página siguiente sigue desde ahí, sin repetir. Así una
   búsqueda que coincide con casi todo, o la lista de una organización chica
   en una cuenta grande, no llega al timeout de la Lambda.
6. Una organización sin sedes responde la lista vacía sin leer fichas.

**El costo:**
- **La lista:** para el médico con una sede, el foco, todas las fichas de la
  cuenta son de la sede. La primera página lee unas 50 fichas y las citas de
  21 pacientes.
- **En cuentas con varias sedes u organizaciones,** recorre las fichas que no
  son del alcance hasta llenar la página.
- **La búsqueda** recorre todas las fichas de la cuenta, porque filtra en
  memoria, y lee las citas sólo de las que coinciden.
- Los índices proyectan el ítem entero: una `ProjectionExpression` achica la
  respuesta, pero no las lecturas que se cobran.
- Si alguna de estas lecturas se vuelve lenta, la alternativa es un ítem por
  paciente y sede, que se acuerda con el humano.

## El plan de la cuenta

`includesPatientRecord(plan)` en `domain/plan-features.ts`: Consultorio,
Clínica y Red. Se lee el plan (`DynamoDBAccountPlans`) antes que nada; en
Gratis o sin suscripción, 402 «Tu plan no incluye la ficha del paciente.».

## Rutas e infraestructura

Cada caso de uso sirve a la sede y a la organización: una Lambda por acción,
con dos rutas.

La policy va en la función, así que cada ruta tiene su Lambda; las de la sede
y la organización comparten el código (`list-patients.handler.ts` y
`search-patients.handler.ts`), que lee el `resourceType` de su policy.

| Lambdas | Rutas |
|---|---|
| `ListClinicPatientsFunction`, `ListOrganizationPatientsFunction` | `GET api/clinics/{resourceId}/patients`, `GET api/organizations/{resourceId}/patients` |
| `SearchClinicPatientsFunction`, `SearchOrganizationPatientsFunction` | `POST …/patients/search`, en las dos |

- Policy: `member: true` con `resourceType` `CLINIC` u `ORGANIZATION`, sin
  roles.
- Tabla: `GetItem` en `ACCOUNT#*` (y `CLINIC#*` en las de sede, como toda ruta
  de sede); GSI1 en `ACCOUNT#*`, y en las de organización también `ORG#*`;
  GSI2 en `PATIENT#*`.
- El código de armado es uno solo (`patients-dependencies.ts`).

## La ficha (parte 3)

`GetPatientUseCase` (`application/get-patient.usecase.ts`), en este orden:

1. El plan: 402 si no incluye la ficha.
2. A la vez: el alcance (`resolvePatientScope`, el mismo de la lista, ahora en
   `application/patient-scope.ts`), la ficha por su clave (`PATIENT#<id>`) y
   las citas del paciente en GSI2.
3. 404 si el alcance no es de la cuenta, si la ficha no existe o es de otra
   cuenta, o si ninguna cita del paciente es de las sedes del alcance.
4. El historial y las métricas, con las citas de la organización del alcance:
   de la más nueva a la más antigua, con el nombre de la sede y el del médico
   con su tratamiento (`doctorDisplayName`), leídos una sola vez cada uno (la sede del alcance, una vez más al resolverlo).

La respuesta no lleva el `accountId` de la ficha. Un `patientId` que no es un
ULID responde 404, como uno que no existe, pero después del plan: en Gratis la
ruta responde 402 siempre.

**Otro parámetro en el camino.** `addPrivateRoute` sólo admitía
`{resourceId}`, que es lo único que comprueba la policy. La spec pide
`…/patients/{patientId}`, así que se admite también `{patientId}`, sólo dentro
de `{resourceId}` (después de él en el camino) y en una lista explícita (`SCOPED_PATH_PARAMETERS` en
`infra/api-gateway.ts`): el handler lo acota a la cuenta de la membership.

| Lambdas | Rutas |
|---|---|
| `GetClinicPatientFunction`, `GetOrganizationPatientFunction` | `GET api/clinics/{resourceId}/patients/{patientId}`, `GET api/organizations/{resourceId}/patients/{patientId}` |

- Policy: `member: true`, sin roles.
- Tabla: `GetItem` en `ACCOUNT#*`, `PATIENT#*`, `CLINIC#*` (las sedes del
  historial, también en la de organización) y `USER#*` (los médicos); GSI1 en
  `ORG#*` sólo en la de organización; GSI2 en `PATIENT#*`.

## Editar la ficha (parte 4)

`UpdatePatientUseCase` (`application/update-patient.usecase.ts`), en este
orden:

1. El plan: 402 si no incluye la ficha, aunque el cuerpo o el id no sirvan.
2. El cuerpo: 400 con el mensaje del primer campo inválido. Sin cuerpo o con
   un JSON roto, también 400. Los campos que no son de la ficha, como el
   documento, se ignoran, como en Railway.
3. La ficha en el alcance (`findPatientInScope`, la misma lectura de la parte
   3, ahora en `patient-scope.ts`): 404 si no está.
4. Los datos de salud: con otro rol que `ADMIN` o `DOCTOR`, 403 sin escribir.
5. Una sola escritura (`UpdateItem` en `PATIENT#<id>`), con la condición
   `ItemType = PATIENT AND AccountId = <cuenta>`: si la ficha cambió entre la
   lectura y la escritura, 404. Responde 204.

- **Lo que se borra** (`null`) no se guarda como null: se quita el atributo, y
  la lectura lo da por vacío. Por eso `BirthDate` pasa a ser opcional en el
  esquema y `birthDate` puede ser `null` en la lectura, como en Railway.
- **`allergiesReviewedAt`:** el caso de uso decide `stamp` o `clear` con la
  regla de Railway, y el repositorio sella con
  `if_not_exists(AllergiesReviewedAt, :ahora)`: la primera fecha se queda sin
  leerla antes.
- **Largos máximos**, que Railway no tenía: 200 caracteres en los textos
  cortos, 5000 en antecedentes y medicamentos, y hasta 100 alergias. La ficha
  es un solo ítem de DynamoDB, que no pasa de 400 KB.
- `UpdatedAt` y `UpdatedBy` se escriben en cada edición, con el usuario de la
  sesión.
- **Como en Railway:** un texto opcional vacío se guarda vacío, no se borra
  (para borrarlo se manda `null`), y un cuerpo `{}` es válido: sólo sella
  `UpdatedAt` y `UpdatedBy`.

| Lambdas | Rutas |
|---|---|
| `UpdateClinicPatientFunction`, `UpdateOrganizationPatientFunction` | `PATCH api/clinics/{resourceId}/patients/{patientId}`, `PATCH api/organizations/{resourceId}/patients/{patientId}` |

- Policy: `member: true`, sin roles: el rol se mira por campo.
- Tabla: `GetItem` en `ACCOUNT#*` y `PATIENT#*` (y `CLINIC#*` en la de sede,
  como toda ruta de sede: la de organización no lee sedes); `UpdateItem` sólo
  en `PATIENT#*`; GSI1 en `ORG#*` sólo en la de organización; GSI2 en
  `PATIENT#*`.

## Partes

1. La spec (#256).
2. La lista y la búsqueda, en la sede y en la organización.
3. La ficha: los datos, el historial y las métricas (#260).
4. Editar la ficha: el repositorio (4a, #261) y la ruta (4b, #262).
5. Platform: plan y código.
