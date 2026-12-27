# Notas: el consultorio gestiona citas por el paciente

Ideas acordadas el 26 de diciembre de 2026 para escribir el PRD **después de
terminar la migración a serverless**, y no antes, para no construir sobre el
api de Railway lo que después habría que rehacer. No es un plan ni un PRD:
el product-manager parte de aquí.

## El caso

Un paciente mayor, sin correo, para quien la recepcionista del consultorio
hace la reserva. Hoy no tiene cómo pasar: la reserva exige correo, no existen
las citas creadas por el consultorio, el consultorio no puede cancelar ni
mover citas desde el panel, y sin correo el paciente no recibe el link de
autogestión ni, en el futuro, los recordatorios.

## El enfoque

- **El problema es el canal, no el correo.** El link de autogestión no depende
  del correo: el mismo link puede llegar por WhatsApp. El teléfono ya es
  obligatorio al reservar.
- **Cada cita tiene un contacto para los avisos:** correo, WhatsApp o los dos.
  Si es el de un familiar, el sistema no tiene por qué saberlo: no hay un
  campo de «familiar». Quien recibe los avisos ve la sede y la especialidad:
  se cubre con el consentimiento al reservar (validar con un abogado, Ley
  29733).
- **Los avisos van al contacto de la reserva, nunca al de la ficha.** La ficha
  la crea la primera reserva con un documento y no se vuelve a escribir; su
  contacto lo pudo poner otra persona. Ya es así para el correo
  (`backend-infra/docs/spec/manage-link-contact-email`); el teléfono de
  WhatsApp sigue la misma regla.
- **Los avisos son automáticos.** Un botón «Reenviar el link» o «Enviar
  recordatorio» en una cita pendiente es un respaldo, no la forma principal:
  si los avisos dependen de que alguien lo presione, se pierde «el médico no
  coordina nada» y, en la práctica, se olvida.
- **Sin ningún canal,** el consultorio cancela o mueve la cita desde el panel.
  Es una excepción para pocos pacientes, como el teléfono de la sede al llegar
  al tope.

## Las tres features, en este orden

1. **Cancelar y mover citas desde el panel.** Ya aceptado en PRODUCT.md
   («Política de cancelación» y «Estados de cita»). Reutiliza las transacciones
   de la autogestión (cancelar liberando el horario, mover tomando el nuevo).
   Por decidir:
   - Plazo y límite: ¿en cualquier momento antes de la cita y sin límite de
     veces?
   - Quién puede: ¿cualquier miembro, sólo administración y recepción? ¿El
     médico sólo sus citas?
   - Motivo: ¿una lista propia del consultorio o ninguno?
   - El aviso al paciente por sus canales, con el link: sin él, el paciente
     llega a una cita que ya no existe.
   - Registro: «Cancelada por el consultorio» y quién lo hizo, para que el
     historial de la ficha lo distinga.
   - Si el consultorio mueve una cita, ¿el paciente conserva su única
     reprogramación desde el link?
2. **El consultorio agenda por el paciente,** con el rol de recepción. Por
   decidir:
   - El correo, opcional sólo en estas citas; en la reserva del paciente sigue
     obligatorio (es su canal y frena las reservas falsas). Hoy el correo es
     obligatorio en la ficha y en su edición.
   - Si estas citas cuentan en el tope de citas al mes: si no cuentan, el tope
     deja de medir el trabajo del consultorio.
3. **WhatsApp como canal opcional** junto al correo: uno, otro o los dos, con
   el teléfono de la reserva. Saca de la pausa a WhatsApp y a los
   recordatorios (PRODUCT.md, «Sólo si los clientes lo piden»): este caso es
   esa señal. Ver el cupo por plan en «Comunicación con el paciente».
4. **Un médico en dos cuentas con el mismo correo.** Hoy un correo es una
   persona de una sola cuenta: quien atiende en su consultorio y también en la
   clínica de un colega, los dos en WizyDoc, necesita dos correos. En Railway
   pasa lo mismo. Conversado el 26 de diciembre de 2026: no se resuelve en la
   migración. Antes de decidir, validar con médicos reales cuántos usan el
   mismo correo personal en varios lugares; el humano supone que en una clínica
   el correo suele ser corporativo. Por decidir:
   - Si se permite: varias identidades por correo, elegir la cuenta al entrar
     y cambiarla desde el panel, y qué es de cada cuenta (perfil, horario,
     especialidades).
   - Relación con `backend-infra/docs/spec/invitee-sign-up`: hoy registrarse
     libera al invitado que nunca creó su contraseña, para que invitar un
     correo ajeno no lo bloquee.
