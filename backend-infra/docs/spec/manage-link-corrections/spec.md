# Correcciones al link de autogestión

Cambia dos puntos de [la spec del link](../appointment-self-management/spec.md),
ya mergeada (#245). Lo demás sigue igual.

## 1. La vista no trae el nombre del paciente

- **Por qué:** reservar con un documento que ya tiene ficha reutiliza esa
  ficha. Quien reserva con el DNI de otra persona y su propio correo recibe el
  link, y si la vista trajera el nombre de la ficha, sabría quién es paciente
  de la sede y cómo se llama. La reserva ya evita esto: su correo usa lo que se
  escribió, nunca la ficha.
- **Qué cambia:** `POST /api/booking/manage` no devuelve `patientName`, y
  tampoco lo devolverán cancelar ni reprogramar. Platform saluda sin nombre.
- **Respecto del api viejo:** el api de Railway mostraba el nombre de pila.
  Se deja de mostrar a propósito.

## 2. El límite por IP de las rutas del link

- **Por qué:** la spec dice que las rutas se limitan «como el resto del
  portal», pero el portal no tiene límite por IP todavía (WIZ-44).
- **Qué cambia:** las cinco rutas del link comparten un límite de 30 pedidos
  por minuto por IP. Pasado el límite responden 429 «Demasiados intentos.
  Intenta de nuevo en unos minutos.», sin leer la cita.
- **Cuándo:** en su propia parte, antes de que platform use las rutas. Hasta
  entonces «ver» queda sin límite: no permite adivinar links, porque el secreto
  tiene 256 bits y todo link que no sirve responde lo mismo.

## Criterios de aceptación

- La vista del link no trae el nombre del paciente.
- Si ya no existe la sede de la cita, el link responde 404 «Este enlace ya no
  está disponible.».
- Con más de 30 pedidos en un minuto desde una IP, las rutas del link
  responden 429 sin leer la cita (en la parte del límite).
