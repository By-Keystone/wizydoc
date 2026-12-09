# La cita y la ficha del paciente en backend-infra

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como primera parte del portal de reservas.
- **Decidido por el humano el 9 de diciembre de 2026:** el portal se migra en
  cuatro specs, en este orden:
  1. esta: cómo se guardan la cita y la ficha, sin rutas;
  2. ver el portal: la sede, los médicos y los horarios libres;
  3. reservar;
  4. el tope del mes: el estado del link, las reservas perdidas y los avisos
     al dueño.
- **Aprobado por el humano el 9 de diciembre de 2026:** los ítems del plan, el
  ítem del mes de la cuenta para el tope, la ficha y la cita en un mismo
  subdominio y el horario tomado por sede.
- La autogestión del paciente (cancelar y reprogramar desde el correo) va en
  una spec aparte, después del portal.
- **Reemplaza en backend-infra** a las tablas `appointment` y `patient` del
  api de Railway, y a su índice único `appointment_doctor_slot_active_key`.

## Qué cambia

Esta spec no agrega rutas. Deja en backend-infra la cita, la ficha del
paciente y una operación, «reservar», que las specs 3 y 4 exponen por HTTP.

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| El médico de una cita es un `doctorProfileId` (un perfil por sede). | El médico es su usuario en esa sede: `doctorUserId` y `clinicId`. |
| La especialidad de la cita es el nombre de la especialidad. | Igual: el nombre, como lo eligió el médico en «Dónde atiendes». |
| Un médico no tiene dos citas activas a la misma hora (índice único). | Igual, en esa sede. |
| La ficha es única por cuenta, tipo y número de documento. | Igual. |
| El tope del mes se protege bloqueando la fila de la cuenta. | Se protege con un ítem por cuenta y mes (ver «El tope del mes»). |

## La cita

- **Qué guarda:** la cuenta, la organización, la sede, el médico
  (`doctorUserId`), el paciente, la especialidad, el instante de inicio, la
  duración en minutos (hoy siempre 30), el estado, cuándo se reservó y el mes
  de la reserva.
- **El instante y la hora de pared:** se guarda el instante (UTC) y además la
  fecha y la hora de pared de la sede, porque el horario del médico y los
  bloques libres están en hora de pared. La conversión usa el huso de la sede,
  `America/Lima`, nunca el del servidor.
- **El mes de la reserva** es el mes calendario de Lima en que el paciente
  reservó, no el de la cita: es lo que cuenta el tope del mes (PRODUCT.md).
- **Estados:** `PENDING`, `CONFIRMED`, `CANCELLED`, `COMPLETED` y `NO_SHOW`,
  los mismos del api de Railway. Una cita nueva nace `PENDING`. Bloquean el
  horario `PENDING`, `CONFIRMED` y `COMPLETED`.

## La ficha del paciente

- Una por cuenta, tipo y número de documento (`DNI`, `CE` o `PASSPORT`).
- Guarda lo que pide el portal: nombre, apellido, tipo y número de documento,
  teléfono, correo y fecha de nacimiento. El resto de la ficha (sexo, contacto
  de emergencia, aseguradora y datos de salud) va en la spec de la ficha.
- **Reservar reutiliza la ficha y nunca la modifica**, como hoy: el portal es
  anónimo, así que quien reserva con un documento que ya existe no puede
  cambiar los datos de esa ficha.

## Reservar

Una sola operación que, en una transacción:

- crea la ficha si el documento no existe en la cuenta, o toma la que existe;
- crea la cita `PENDING`;
- toma el horario del médico en esa sede: si otra reserva lo tomó antes, no se
  crea nada y el resultado es «horario tomado»;
- suma la reserva al mes de la cuenta sin pasar el tope del plan: si el mes ya
  llegó al tope, no se crea nada y el resultado es «tope alcanzado».

Las validaciones de la entrada, que el médico atienda esa especialidad y que
el horario esté en su disponibilidad son de la spec 3.

## El tope del mes

- La reserva se cuenta en el mes en que se hizo y no se descuenta nunca: ni si
  se cancela ni si queda en «no asistió». Reprogramar no cuenta otra vez.
- En DynamoDB no hay bloqueo de fila: para que dos reservas a la vez no pasen
  el tope, el mes de cada cuenta tiene su propio ítem con cuántas reservas
  lleva, y la transacción de reservar lo aumenta sólo si sigue por debajo del
  tope.
- Es una excepción a «nada de contadores» (AGENTS.md de la raíz): sin ese
  ítem, contar con una consulta no impide que dos reservas simultáneas pasen
  el tope.
- Un plan sin tope (Red) también suma: así el número del mes sigue siendo
  correcto si la cuenta cambia de plan.
- Reabrir un link a mano borrando citas falsas (PRODUCT.md, riesgos) exige
  ahora también bajar ese número. Lo hace WizyDoc a mano.

## Lo que «reservar» exige a quien la llama

«Reservar» confía en lo que recibe. Las rutas de las specs 3 y 4 tienen que:

- leer la cuenta y la organización de la sede, nunca del cuerpo del pedido;
- leer el tope del plan de la cuenta en el servidor;
- comprobar que el médico atienda en la sede esa especialidad y que la hora
  esté en sus bloques libres;
- no mostrar ni mandar al paciente datos de una ficha que ya existía: sólo lo
  que él mismo escribió;
- limitar los pedidos por IP (WIZ-44) y validar el documento por tipo.

## Fuera de alcance

- Las rutas: ver el portal, reservar, el estado del link y las reservas
  perdidas (specs 2 a 4).
- Los correos.
- La autogestión y su token de acceso.
- Cancelar o mover citas desde el panel, los estados después de `PENDING`, la
  agenda y las métricas.
- El resto de la ficha y la lista de pacientes.

## Criterios de aceptación

- Reservar con un documento nuevo crea la ficha y una cita `PENDING`, con el
  mes de la reserva en hora de Lima.
- Reservar con un documento que ya existe en la cuenta usa esa ficha y no
  cambia sus datos.
- El mismo documento en otra cuenta crea otra ficha.
- Reservar un horario que el médico ya tiene tomado en esa sede no crea nada
  y responde «horario tomado».
- El mismo horario con otro médico, o con el mismo médico en otra sede, sí se
  puede reservar.
- Reservar cuando el mes de la cuenta llegó al tope no crea nada y responde
  «tope alcanzado».
- Con un plan sin tope, reservar siempre suma al mes.
- Una reserva hecha el último día del mes a las 23:30 de Lima cuenta en ese
  mes, aunque en UTC ya sea el mes siguiente.
- La cita guarda la fecha y la hora de pared de la sede y el instante que les
  corresponde en `America/Lima`.
- Una hora de pared que no existe no se reserva: el 30 de febrero no es el 2
  de marzo.
