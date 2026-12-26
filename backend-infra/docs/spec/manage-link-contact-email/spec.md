# Los avisos del link van al correo de la reserva

Cambia [la spec del link](../appointment-self-management/spec.md), ya mergeada
(#245), en a quién se avisa. Sigue a [las
correcciones](../manage-link-corrections/spec.md).

## Por qué

La ficha del paciente la crea la primera reserva con ese documento y después
no se vuelve a escribir. Su correo lo pudo poner otra persona: quien reservó
primero con el DNI de alguien, un familiar, o un correo viejo. Si el aviso de
una cancelación fuera a la ficha, como en el api de Railway, el link de la
cita llegaría a esa persona, y con él vería la sede, el médico, la
especialidad y la fecha de alguien a quien identifica por su DNI.

## Qué cambia

- La cita guarda el correo que se escribió al reservar (`ContactEmail`), sólo
  en los planes de pago, que son los que tienen link. Es el mismo correo que
  recibió la confirmación con el link.
- Los avisos al paciente de cancelar y reprogramar van a ese correo, nunca al
  de la ficha.
- Saludan sin nombre: el de la ficha puede ser de otra persona.
- Una cita sin ese correo (reservada antes de este cambio) no avisa al
  paciente; al médico sí.

Sin ítems ni índices nuevos: es un atributo más del ítem de la cita. No copia
un dato que ya exista: la ficha guarda el correo de la primera reserva, no el
de cada una.

## Criterios de aceptación

- Al reservar en un plan de pago, la cita guarda el correo que se escribió; en
  Gratis, no.
- Al cancelar, el aviso al paciente va al correo de la reserva, con el link y
  sin nombre.
- Una cita sin el correo de la reserva no avisa al paciente, pero sí al médico.
