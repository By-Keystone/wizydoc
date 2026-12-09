import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import type {
  Booking,
  BookingOutcome,
  IAppointments,
} from "../../../domain/repository/appointment.repository";
import type { PatientDocument } from "../../../domain/patient.entity";
import {
  accountBookingsKey,
  fromAppointmentToDynamo,
  fromPatientDocumentToDynamo,
  fromPatientToDynamo,
  fromTakenSlotToDynamo,
  patientDocumentKey,
} from "./appointment.mappers";
import {
  ACCOUNT_BOOKINGS_ITEM_TYPE,
  PATIENT_DOCUMENT_ITEM_TYPE,
  type PatientDocumentDynamoDBSchema,
} from "./appointment.schema";

const CONDITION_FAILED = "ConditionalCheckFailed";
const TRANSACTION_CONFLICT = "TransactionConflict";

const cancellationCodes = (error: unknown): (string | undefined)[] =>
  error instanceof TransactionCanceledException
    ? (error.CancellationReasons ?? []).map(({ Code }) => Code)
    : [];

const isLostRace = (code: string | undefined) =>
  code === CONDITION_FAILED || code === TRANSACTION_CONFLICT;

export class AppointmentRepository implements IAppointments {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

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
}
