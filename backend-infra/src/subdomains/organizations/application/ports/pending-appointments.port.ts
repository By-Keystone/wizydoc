import type { ULID } from "ulid";

// La cita la escribe `appointments`; `organizations` sólo cuenta las que un
// médico tiene por atender, para decir dónde sigue atendiendo
// (docs/spec/user-invitations). La prueba de contrato comprueba que coincide.
export interface IPendingAppointments {
  /** Las pendientes o confirmadas del médico en la sede, desde `from`. */
  countPending(clinicId: ULID, doctorUserId: ULID, from: Date): Promise<number>;
}
