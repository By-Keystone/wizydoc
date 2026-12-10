# Inicio de la sede: el uso del mes y las reservas perdidas

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como primera parte de Inicio de la sede.
- **Reemplaza en backend-infra** a `GET /clinic/{resourceId}/booking-usage`
  del api de Railway, que llena la tarjeta de uso de Inicio de la sede
  (`/account/{accountId}/clinic/{clinicId}/dashboard`).
- **Usa lo que ya guardan** las specs del portal: las reservas del mes
  (`booking-reserve`), las reservas perdidas (`booking-closed-link`) y el plan
  de la cuenta. No guarda nada nuevo.
- **Producto:** `docs/features/tope-citas-mes/prd.md`, secciones 7.1 y 7.2.
  Esta spec no cambia lo que muestra la tarjeta.
- **Decidido por el humano el 10 de diciembre de 2026:** el uso del mes es la
  primera parte de Inicio de la sede; después vienen el estado del link y los
  primeros pasos, las citas de hoy y las métricas.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| Las reservas perdidas: una por navegador y por día, según la marca del navegador. | Una por visitante y por día en cada sede, según la cookie anónima (`booking-closed-link`). |
| El contacto para pacientes de la sede, si un administrador lo agregó. | Siempre `null` por ahora: backend-infra todavía no guarda ese contacto. Llega con la configuración de la sede. |
| El resto (plan, tope, mes, reservas del mes, plan siguiente). | Igual. |

## `GET /api/clinics/{resourceId}/booking-usage`

El uso del mes de la cuenta, visto desde una de sus sedes. Lo ve sólo un
administrador, en la tarjeta de uso de Inicio.

- Ruta privada: exige la sesión, el correo confirmado y el onboarding
  terminado.
- La `policy()` exige ser miembro de la sede (`CLINIC`) con rol `ADMIN`. Vale
  también el administrador de su organización.
- **El mes** es el mes de Lima en que se pide.
- **Las reservas del mes** son las de toda la cuenta, sumando todas sus sedes:
  el mismo número que decide el tope.
- **Las reservas perdidas del mes** son las de toda la cuenta, sin desglose
  por sede ni por médico (r-5 del PRD).

| Código | Cuándo | Cuerpo |
|---|---|---|
| 200 | Siempre que pueda verlo. | Ver abajo. |
| 401 | Sin sesión válida (lo responde el gateway). | — |
| 403 | Es miembro sin rol `ADMIN`, o le falta terminar el onboarding (lo responde la policy). | `{ "message": "No tienes permiso para hacer esto." }`, o el del onboarding |
| 404 | No es miembro de la sede, o no existe (lo responde la policy). | `{ "message": "No encontramos lo que buscas." }` |
| 500 | Falla DynamoDB, o la cuenta no tiene suscripción. | `{ "message": "No pudimos cargar el uso de citas del mes. Intenta de nuevo." }` |

**El cuerpo del 200**, con la misma forma que hoy:

```json
{
  "plan": "FREE",
  "monthlyCap": 10,
  "month": "2026-12",
  "renewsOn": "2027-01-01",
  "bookedThisMonth": 8,
  "missedThisMonth": 3,
  "nextPlan": { "plan": "CONSULTORIO", "monthlyCap": 150 },
  "patientContact": null
}
```

- `plan`: `FREE`, `CONSULTORIO`, `CLINICA` o `RED`.
- `monthlyCap`: `null` en Red, que no tiene tope.
- `month`: `AAAA-MM`. `renewsOn`: `AAAA-MM-DD`, el 1 del mes siguiente.
- `bookedThisMonth` y `missedThisMonth`: enteros de 0 en adelante.
- `nextPlan`: `null` en Red. El de Clínica es Red, con `monthlyCap: null`.
- `patientContact`: `null` hasta migrar la configuración de la sede.

## Fuera de alcance

- Guardar o editar el contacto para pacientes de la sede.
- El estado del link, los primeros pasos, las citas de hoy y las métricas de
  Inicio de la sede.
- Conectar la tarjeta en platform: va en su propio plan.

## Criterios de aceptación

- El administrador de la sede recibe el plan, el tope, el mes de Lima, el 1 del
  mes siguiente, las reservas del mes, las reservas perdidas del mes y el plan
  siguiente de su cuenta.
- El administrador de la organización también lo recibe.
- Un miembro de la sede sin rol `ADMIN` recibe 403.
- Quien no es miembro de la sede recibe 404.
- Las reservas y las reservas perdidas son las de toda la cuenta: suman las de
  todas sus sedes.
- Las reservas perdidas de otra cuenta, o de otro mes, no se cuentan.
- Un mes sin reservas ni reservas perdidas responde cero y cero.
- El mes es el de Lima: el 31 de diciembre a las 22:30 de Lima responde
  diciembre, aunque en UTC ya sea enero.
- En Red, `monthlyCap` y `nextPlan` son `null`. En Clínica, `nextPlan` es Red
  con `monthlyCap: null`.
- `patientContact` es `null`.
- Si falla DynamoDB, responde 500 con su mensaje.
