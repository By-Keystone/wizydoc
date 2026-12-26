import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import { type WallTime, wallTimeToInstant } from "../../../../../clinic-time";
import {
  appointmentGsiSk,
  appointmentPk,
  clinicPk,
  NO_SORT_KEY,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import {
  type Appointment,
  BLOCKING_STATUSES,
} from "../../../domain/appointment.entity";
import type { CapNoticeKind, MonthUsage } from "../../../domain/cap-notice";
import { MAX_RESCHEDULES } from "../../../domain/self-management";
import type {
  Booking,
  BookingOutcome,
  Cancellation,
  IAppointments,
  Reschedule,
} from "../../../domain/repository/appointment.repository";
import type { PatientDocument } from "../../../domain/patient.entity";
import {
  accountBookingsKey,
  fromAppointmentToDynamo,
  fromDynamoToAppointment,
  fromPatientDocumentToDynamo,
  fromPatientToDynamo,
  fromTakenSlotToDynamo,
  patientDocumentKey,
} from "./appointment.mappers";
import {
  ACCOUNT_BOOKINGS_ITEM_TYPE,
  type AccountBookingsDynamoDBSchema,
  APPOINTMENT_ITEM_TYPE,
  type AppointmentDynamoDBSchema,
  PATIENT_DOCUMENT_ITEM_TYPE,
  type PatientDocumentDynamoDBSchema,
} from "./appointment.schema";

/** GSI1 agrupa bajo `CLINIC#<id>` las citas de la sede. */
const CLINIC_INDEX = "GSI1";
const APPOINTMENT_KEY_PREFIX = "APPOINTMENT#";
const CONDITION_FAILED = "ConditionalCheckFailed";
const TRANSACTION_CONFLICT = "TransactionConflict";

const cancellationCodes = (error: unknown): (string | undefined)[] =>
  error instanceof TransactionCanceledException
    ? (error.CancellationReasons ?? []).map(({ Code }) => Code)
    : [];

// Dónde se marca cada aviso en el ítem de las reservas del mes.
const CAP_NOTICE_ATTRIBUTES: Record<
  CapNoticeKind,
  "WarningSentForCaps" | "CapReachedSentForCaps"
> = {
  warning: "WarningSentForCaps",
  reached: "CapReachedSentForCaps",
};

const isLostRace = (code: string | undefined) =>
  code === CONDITION_FAILED || code === TRANSACTION_CONFLICT;

export class AppointmentRepository implements IAppointments {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findById(appointmentId: ULID): Promise<Appointment | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: appointmentPk(appointmentId), SK: NO_SORT_KEY },
        ConsistentRead: true,
      }),
    );
    const item = Item as AppointmentDynamoDBSchema | undefined;
    return item?.ItemType === APPOINTMENT_ITEM_TYPE
      ? fromDynamoToAppointment(item)
      : undefined;
  }

  async findPatientId(
    accountId: ULID,
    document: PatientDocument,
  ): Promise<ULID | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: patientDocumentKey(accountId, document),
        ConsistentRead: true,
      }),
    );
    const item = Item as PatientDocumentDynamoDBSchema | undefined;
    return item?.ItemType === PATIENT_DOCUMENT_ITEM_TYPE
      ? item.PatientId
      : undefined;
  }

  async countBookings(accountId: ULID, month: string): Promise<number> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: accountBookingsKey({ accountId, bookingMonth: month }),
        ProjectionExpression: "#ItemType, #Count",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#Count": "Count",
        },
        ConsistentRead: true,
      }),
    );
    return Item?.ItemType === ACCOUNT_BOOKINGS_ITEM_TYPE
      ? Number(Item.Count ?? 0)
      : 0;
  }

  async findBlockingWallTimes(
    clinicId: ULID,
    doctorUserId: ULID,
    from: Date,
    to: Date,
  ): Promise<WallTime[]> {
    // Las claves siguen con `#<id>` después del instante: `BETWEEN` con el
    // instante de `to` solo deja afuera las citas de ese instante, y así el
    // rango es `[from, to)`.
    const items = await queryAllPages<
      Pick<
        AppointmentDynamoDBSchema,
        "ItemType" | "DoctorUserId" | "Status" | "WallDate" | "WallTime"
      >
    >(this.client, {
      TableName: this.tableName,
      IndexName: CLINIC_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND #GSI1SK BETWEEN :from AND :to",
      ProjectionExpression:
        "#ItemType, #DoctorUserId, #Status, #WallDate, #WallTime",
      ExpressionAttributeNames: {
        "#GSI1PK": "GSI1PK",
        "#GSI1SK": "GSI1SK",
        "#ItemType": "ItemType",
        "#DoctorUserId": "DoctorUserId",
        "#Status": "Status",
        "#WallDate": "WallDate",
        "#WallTime": "WallTime",
      },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":from": `${APPOINTMENT_KEY_PREFIX}${from.toISOString()}`,
        ":to": `${APPOINTMENT_KEY_PREFIX}${to.toISOString()}`,
      },
    });
    return items
      .filter(
        (item) =>
          item.ItemType === APPOINTMENT_ITEM_TYPE &&
          item.DoctorUserId === doctorUserId &&
          BLOCKING_STATUSES.includes(item.Status),
      )
      .map((item) => ({ date: item.WallDate, time: item.WallTime }));
  }

  // `attribute_not_exists`: en el horario y el documento es la regla del
  // índice único; en la ficha y la cita, que un id nuevo nunca pise nada.
  private put(Item: object) {
    return {
      Put: {
        TableName: this.tableName,
        Item,
        ConditionExpression: "attribute_not_exists(PK)",
      },
    };
  }

  // La ficha que ya existe no se toca: sólo se comprueba que el documento
  // siga apuntando a ella.
  private patientItems({ appointment, document, newPatient }: Booking) {
    if (newPatient) {
      return [
        this.put(fromPatientToDynamo(newPatient)),
        this.put(fromPatientDocumentToDynamo(newPatient)),
      ];
    }
    return [
      {
        ConditionCheck: {
          TableName: this.tableName,
          Key: patientDocumentKey(appointment.accountId, document),
          ConditionExpression: "#PatientId = :patientId",
          ExpressionAttributeNames: { "#PatientId": "PatientId" },
          ExpressionAttributeValues: { ":patientId": appointment.patientId },
        },
      },
    ];
  }

  // Suma la reserva al mes; con tope, sólo si el mes sigue por debajo.
  private monthItem({ appointment, monthlyCap }: Booking) {
    return {
      Update: {
        TableName: this.tableName,
        Key: accountBookingsKey(appointment),
        UpdateExpression:
          "ADD #Count :one SET #ItemType = :itemType, #AccountId = :accountId, #Month = :month",
        ...(monthlyCap === null
          ? {}
          : {
              // Con tope 0, ni la primera reserva del mes pasa.
              ConditionExpression:
                "(attribute_not_exists(#Count) AND :zero < :cap) OR #Count < :cap",
            }),
        ExpressionAttributeNames: {
          "#Count": "Count",
          "#ItemType": "ItemType",
          "#AccountId": "AccountId",
          "#Month": "Month",
        },
        ExpressionAttributeValues: {
          ":one": 1,
          ":itemType": ACCOUNT_BOOKINGS_ITEM_TYPE,
          ":accountId": appointment.accountId,
          ":month": appointment.bookingMonth,
          ...(monthlyCap === null ? {} : { ":cap": monthlyCap, ":zero": 0 }),
        },
      },
    };
  }

  async book(booking: Booking): Promise<BookingOutcome> {
    const patientItems = this.patientItems(booking);
    const transactItems = [
      ...patientItems,
      this.put(fromTakenSlotToDynamo(booking.appointment)),
      this.monthItem(booking),
      this.put(fromAppointmentToDynamo(booking.appointment)),
    ];
    const slotIndex = patientItems.length;
    const monthIndex = slotIndex + 1;

    try {
      await this.client.send(
        new TransactWriteCommand({ TransactItems: transactItems }),
      );
      return "booked";
    } catch (error) {
      const codes = cancellationCodes(error);
      if (codes.length === 0) throw error;
      // El tope primero, como el api de Railway: con el mes lleno, el link
      // está cerrado aunque el horario también esté tomado.
      if (codes[monthIndex] === CONDITION_FAILED) return "cap-reached";
      // El horario ya tomado. Un `TransactionConflict` sólo dice que otra
      // reserva lo está escribiendo, y esa puede fallar: es un choque, y el
      // reintento dirá si de verdad quedó tomado.
      if (codes[slotIndex] === CONDITION_FAILED) return "slot-taken";
      // Otra reserva escribió a la vez la misma ficha, el mismo horario o el
      // mismo mes.
      if (codes.some((code) => code === TRANSACTION_CONFLICT)) {
        return "conflict";
      }
      if (codes.slice(0, slotIndex).some(isLostRace)) return "conflict";
      throw error;
    }
  }

  async findMonthUsage(accountId: ULID, month: string): Promise<MonthUsage> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: accountBookingsKey({ accountId, bookingMonth: month }),
        ProjectionExpression:
          "#ItemType, #Count, #WarningSentForCaps, #CapReachedSentForCaps",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#Count": "Count",
          "#WarningSentForCaps": "WarningSentForCaps",
          "#CapReachedSentForCaps": "CapReachedSentForCaps",
        },
        ConsistentRead: true,
      }),
    );
    const item = Item as Partial<AccountBookingsDynamoDBSchema> | undefined;
    if (item?.ItemType !== ACCOUNT_BOOKINGS_ITEM_TYPE) {
      return { count: 0, warningSentForCaps: [], capReachedSentForCaps: [] };
    }
    return {
      count: Number(item.Count ?? 0),
      warningSentForCaps: [...(item.WarningSentForCaps ?? [])],
      capReachedSentForCaps: [...(item.CapReachedSentForCaps ?? [])],
    };
  }

  async markCapNoticeSent(
    accountId: ULID,
    month: string,
    kind: CapNoticeKind,
    cap: number,
  ): Promise<boolean> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: accountBookingsKey({ accountId, bookingMonth: month }),
          UpdateExpression: "ADD #Sent :caps",
          // Sólo sobre el mes que ya tiene reservas, y si ese tope no estaba:
          // de dos reservas a la vez, marca una sola.
          ConditionExpression:
            "attribute_exists(PK) AND (attribute_not_exists(#Sent) OR NOT contains(#Sent, :cap))",
          ExpressionAttributeNames: { "#Sent": CAP_NOTICE_ATTRIBUTES[kind] },
          ExpressionAttributeValues: { ":caps": new Set([cap]), ":cap": cap },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  async cancel({
    appointment,
    reason,
    cancelledAt,
  }: Cancellation): Promise<"cancelled" | "changed"> {
    const slot = fromTakenSlotToDynamo(appointment);
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: { PK: appointmentPk(appointment.id), SK: NO_SORT_KEY },
                UpdateExpression:
                  "SET #Status = :cancelled, CancelledAt = :cancelledAt, CancellationReason = :reason",
                // Sólo si sigue activa, con el mismo médico y a la hora que vio
                // el paciente: otra pestaña pudo cancelarla o moverla, y el
                // horario que se libera es el de esa sede, médico y hora.
                ConditionExpression:
                  "ItemType = :itemType AND #Status IN (:pending, :confirmed) AND ClinicId = :clinicId AND DoctorUserId = :doctorUserId AND WallDate = :date AND WallTime = :time",
                ExpressionAttributeNames: { "#Status": "Status" },
                ExpressionAttributeValues: {
                  ":cancelled": "CANCELLED",
                  ":cancelledAt": cancelledAt.toISOString(),
                  ":reason": reason,
                  ":itemType": APPOINTMENT_ITEM_TYPE,
                  ":pending": "PENDING",
                  ":confirmed": "CONFIRMED",
                  ":clinicId": appointment.clinicId,
                  ":doctorUserId": appointment.doctorUserId,
                  ":date": appointment.wall.date,
                  ":time": appointment.wall.time,
                },
              },
            },
            {
              // Libera el horario, pero sólo el de esta cita. Si lo tuviera
              // otra (sólo con datos borrados a mano), no se cancela: es
              // mejor que liberar el horario de otra cita.
              Delete: {
                TableName: this.tableName,
                Key: { PK: slot.PK, SK: slot.SK },
                ConditionExpression:
                  "attribute_not_exists(PK) OR AppointmentId = :appointmentId",
                ExpressionAttributeValues: {
                  ":appointmentId": appointment.id,
                },
              },
            },
          ],
        }),
      );
      return "cancelled";
    } catch (error) {
      // Una condición que falla, o otra escritura de la misma cita en curso:
      // la cita cambió mientras el paciente elegía. Cualquier otro motivo
      // (un límite de DynamoDB) es un error.
      const codes = cancellationCodes(error);
      if (
        codes.includes(CONDITION_FAILED) ||
        codes.includes(TRANSACTION_CONFLICT)
      ) {
        return "changed";
      }
      throw error;
    }
  }

  async reschedule({
    appointment,
    wall,
  }: Reschedule): Promise<"rescheduled" | "slot-taken" | "changed"> {
    const moved = {
      ...appointment,
      wall,
      scheduledAt: wallTimeToInstant(wall),
    };
    const previousSlot = fromTakenSlotToDynamo(appointment);
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: { PK: appointmentPk(appointment.id), SK: NO_SORT_KEY },
                UpdateExpression:
                  "SET WallDate = :newDate, WallTime = :newTime, ScheduledAt = :scheduledAt, GSI1SK = :gsiSk, GSI2SK = :gsiSk, RescheduleCount = if_not_exists(RescheduleCount, :zero) + :one",
                // Como cancelar: sólo si sigue activa, con el mismo médico, a
                // la hora que se leyó y sin la reprogramación que le toca.
                ConditionExpression:
                  "ItemType = :itemType AND #Status IN (:pending, :confirmed) AND ClinicId = :clinicId AND DoctorUserId = :doctorUserId AND WallDate = :date AND WallTime = :time AND (attribute_not_exists(RescheduleCount) OR RescheduleCount < :max)",
                ExpressionAttributeNames: { "#Status": "Status" },
                ExpressionAttributeValues: {
                  ":newDate": wall.date,
                  ":newTime": wall.time,
                  ":scheduledAt": moved.scheduledAt.toISOString(),
                  ":gsiSk": appointmentGsiSk(moved.scheduledAt, appointment.id),
                  ":zero": 0,
                  ":one": 1,
                  ":max": MAX_RESCHEDULES,
                  ":itemType": APPOINTMENT_ITEM_TYPE,
                  ":pending": "PENDING",
                  ":confirmed": "CONFIRMED",
                  ":clinicId": appointment.clinicId,
                  ":doctorUserId": appointment.doctorUserId,
                  ":date": appointment.wall.date,
                  ":time": appointment.wall.time,
                },
              },
            },
            {
              // Libera el horario anterior, sólo si es de esta cita.
              Delete: {
                TableName: this.tableName,
                Key: { PK: previousSlot.PK, SK: previousSlot.SK },
                ConditionExpression:
                  "attribute_not_exists(PK) OR AppointmentId = :appointmentId",
                ExpressionAttributeValues: {
                  ":appointmentId": appointment.id,
                },
              },
            },
            // Toma el nuevo: su existencia impide otra cita a esa hora.
            this.put(fromTakenSlotToDynamo(moved)),
          ],
        }),
      );
      return "rescheduled";
    } catch (error) {
      const [moveCode, releaseCode, takeCode] = cancellationCodes(error);
      // La cita cambió primero, como el api de Railway: si además el horario
      // se tomó, elegir otro no serviría.
      if (moveCode === CONDITION_FAILED || releaseCode === CONDITION_FAILED) {
        return "changed";
      }
      // Tomado, o otra reserva lo está escribiendo ahora, como en `book`.
      if (takeCode === CONDITION_FAILED || takeCode === TRANSACTION_CONFLICT) {
        return "slot-taken";
      }
      // Otra escritura de la misma cita en curso: que recargue. Cualquier otro
      // motivo es un error.
      if (
        moveCode === TRANSACTION_CONFLICT ||
        releaseCode === TRANSACTION_CONFLICT
      ) {
        return "changed";
      }
      throw error;
    }
  }
}
