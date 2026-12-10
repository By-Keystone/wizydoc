# Los correos al dueño al 80 % y al 100 % del tope

- **Ticket:** pendiente de crear en Linear (proyecto «Serverless migration -
  AWS»), como cuarta parte del portal de reservas, segunda mitad.
- **Sigue a** `docs/spec/booking-reserve/spec.md` (spec 3), que cuenta cada
  reserva en el ítem `BOOKINGS` del mes, y a
  `docs/spec/booking-closed-link/spec.md` (spec 4a), que cierra el link.
- **Reemplaza en backend-infra** a los avisos que hoy manda el api de Railway
  al reservar (`create-appointment.usecase.ts`, plantillas
  `monthly-cap-warning` y `monthly-cap-reached`).
- **Producto:** `docs/features/tope-citas-mes/prd.md`, sección 7.3 (e-1 a
  e-5). Esta spec no cambia lo que dicen los correos.
- **Queda fuera:**
  - ofrecer agregar tarjeta al 80 % y pasar solo al plan siguiente (d-8);
  - correos a otros administradores, o por una reserva perdida (d-16), o por
    un cambio de plan;
  - el correo cuando el link vuelve a abrirse el día 1.

## Qué cambia

| Hoy (api de Railway) | Con esta spec (backend-infra) |
|---|---|
| El aviso sale cuando la reserva deja el mes **exactamente** en el 80 % o en el tope. Si dos reservas a la vez se cruzan, puede no salir ninguno, o salir dos. | Sale con la primera reserva que deja el mes **en o por encima** del 80 % o del tope, y una sola vez: el ítem `BOOKINGS` del mes guarda para qué topes ya salió. |
| Si el plan cambia en el mes, el aviso del tope nuevo sale sólo si se cae justo en su número. | «Una vez por mes y por tope» (e-2): con otro tope en el mes, su aviso sale aunque ya haya salido el del anterior. |

## Cuándo sale cada correo

Después de una reserva que se guardó (201), en una cuenta con tope y con un
plan siguiente (Gratis, Consultorio y Clínica; Red no tiene tope):

- **Aviso del 100 %:** las reservas del mes de Lima llegaron al tope del plan
  y todavía no salió el aviso del 100 % para ese tope en ese mes.
- **Aviso del 80 %:** si no sale el del 100 %, las reservas del mes llegaron al
  80 % del tope, redondeado hacia arriba (8 de 10, 120 de 150, 480 de 600), y
  todavía no salió el aviso del 80 % para ese tope en ese mes.

Las reservas del mes se leen después de guardar la cita, con lectura
consistente. Cada aviso se marca como enviado antes de mandarlo, con una
condición, para que dos reservas a la vez no manden dos: lo manda la que
marca. Si el envío falla, queda marcado y no se reintenta (e-5).

Ninguno de los dos cambia la respuesta al paciente: si algo falla, se registra
en el log y la reserva responde 201 igual.

## Destinatario y contenido

- **A quién:** sólo al dueño de la cuenta, al correo de su usuario (e-1).
- **«Hola {nombre de pila},»:** el nombre del dueño. Si todavía no lo
  completó, «Hola,».
- **Ningún dato de pacientes:** sólo cantidades, planes, el mes y fechas
  (e-5). Las fechas van en hora de Lima, sin rotular la zona.

**Aviso del 80 %**

- Asunto: «Llevas {reservas} de las {tope} citas de tu plan este mes».
- Cuerpo: «Tus pacientes ya reservaron {reservas} de las {tope} citas que
  incluye tu plan {plan} en {mes}. Cuando lleguen a {tope}, tu link de
  reservas dejará de recibir citas hasta el {1 del mes siguiente}. Las citas
  ya reservadas no cambian.» y la línea del plan siguiente.

**Aviso del 100 %**

- Asunto: «Tu link de reservas ya no recibe citas este mes».
- Cuerpo: «Tus pacientes reservaron las {tope} citas que incluye tu plan
  {plan} en {mes}. Desde ahora, quien abra tu link verá «Este consultorio no
  está recibiendo reservas en línea por ahora». Las citas ya reservadas no
  cambian. Tu link vuelve a recibir reservas el {1 del mes siguiente}, o
  desde que pases al plan {plan siguiente}.», la línea del plan siguiente y
  «En tu panel verás cuántos pacientes intentan reservar y no pueden.»

**Común a los dos**

- La línea del plan siguiente: «El plan {plan siguiente} incluye {tope
  siguiente} citas al mes.» Para Clínica, el siguiente es Red: «El plan Red se
  arma a la medida de tu red.»
- Botón «Pedir el plan {plan siguiente}»: abre el WhatsApp de WizyDoc con el
  mensaje «Hola, soy {nombre} {apellido} ({correo}), de {sede}. Quiero
  activar el plan {plan siguiente} en WizyDoc.», como hoy.
- Si la sede donde se reservó no tiene contacto para pacientes: «Tus pacientes
  no verán ningún número para contactarte. Puedes agregarlo desde tu panel.»
- Botón «Ir a mi panel»: el panel de la sede donde se reservó.

## Fuera de alcance

- Lo que ya dice «Queda fuera» arriba.
- Mostrar el uso del mes en Inicio (va con Inicio de la sede).

## Criterios de aceptación

- La reserva que deja el mes en el 80 % del tope manda el aviso del 80 % al
  dueño de la cuenta.
- La reserva que deja el mes en el tope manda el aviso del 100 % al dueño, y
  no el del 80 %.
- Una reserva por debajo del 80 % no manda ningún aviso.
- El aviso del 80 % sale una sola vez en el mes: la reserva siguiente, ya por
  encima del 80 %, no lo repite.
- Si el aviso del 80 % no salió (el mes saltó del 79 % al 85 % con un cambio
  de plan), sale con la primera reserva por encima del 80 %.
- Con otro tope en el mismo mes (cambio de plan), su aviso sale aunque ya
  haya salido el del tope anterior.
- Dos reservas a la vez que cruzan el 80 % mandan un solo aviso.
- Una cuenta en el plan Red no recibe avisos.
- El aviso va al correo del dueño de la cuenta, aunque la reserva sea en una
  sede donde el dueño no atiende, y nunca a otro administrador.
- Los avisos usan el mes de Lima de la reserva y el 1 del mes siguiente.
- Con el plan Clínica, la línea del plan siguiente dice que Red se arma a la
  medida.
- Si la sede no tiene contacto para pacientes, el aviso suma la línea para
  agregarlo; si lo tiene, no.
- Ningún aviso lleva el nombre, el documento, el correo ni el teléfono del
  paciente.
- Si mandar el aviso falla, la reserva responde 201 igual y el aviso no se
  reintenta con la reserva siguiente.
