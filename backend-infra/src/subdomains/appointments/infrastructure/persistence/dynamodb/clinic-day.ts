import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  appointmentGsiSkBound,
  clinicPk,
  memberGsi1Sk,
  NO_SORT_KEY,
  patientPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type {
  ClinicDayAppointment,
  ClinicDayPatient,
  IClinicDay,
} from "../../../application/ports/clinic-day.port";
import {
  APPOINTMENT_ITEM_TYPE,
  type AppointmentDynamoDBSchema,
  PATIENT_ITEM_TYPE,
  type PatientDynamoDBSchema,
} from "./appointment.schema";

/** GSI1 agrupa bajo `CLINIC#<id>` las citas, los miembros y los horarios. */
const CLINIC_INDEX = "GSI1";
// La membership la escribe `organizations`: contracts.test.ts comprueba que su
// `ItemType` coincide.
const MEMBERSHIP_ITEM_TYPE = "MEMBERSHIP";

type AppointmentItem = Pick<
  AppointmentDynamoDBSchema,
  | "ItemType"
  | "Id"
  | "DoctorUserId"
  | "PatientId"
  | "Specialty"
  | "WallTime"
  | "ScheduledAt"
  | "DurationMinutes"
  | "Status"
>;

type PatientItem = Pick<
  PatientDynamoDBSchema,
  "ItemType" | "Name" | "LastName" | "Phone"
>;

export class DynamoDBClinicDay implements IClinicDay {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async findAppointments(
    clinicId: ULID,
    from: Date,
    to: Date,
  ): Promise<ClinicDayAppointment[]> {
    // Toda cita que empieza en `to` ordena después de su límite: el rango es
    // `[from, to)`.
    const items = await queryAllPages<AppointmentItem>(this.client, {
      TableName: this.tableName,
      IndexName: CLINIC_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND #GSI1SK BETWEEN :from AND :to",
      ExpressionAttributeNames: { "#GSI1PK": "GSI1PK", "#GSI1SK": "GSI1SK" },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":from": appointmentGsiSkBound(from),
        ":to": appointmentGsiSkBound(to),
      },
    });
    return items
      .filter(({ ItemType }) => ItemType === APPOINTMENT_ITEM_TYPE)
      .map((item) => ({
        id: item.Id,
        doctorUserId: item.DoctorUserId,
        patientId: item.PatientId,
        specialty: item.Specialty,
        wallTime: item.WallTime,
        scheduledAt: new Date(item.ScheduledAt),
        durationMinutes: item.DurationMinutes,
        status: item.Status,
      }));
  }

  async findPatient(patientId: ULID): Promise<ClinicDayPatient | undefined> {
    // Sólo los datos básicos: el documento, el correo y la fecha de
    // nacimiento no salen de la tabla.
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: patientPk(patientId), SK: NO_SORT_KEY },
        ProjectionExpression: "#ItemType, #Name, #LastName, #Phone",
        ExpressionAttributeNames: {
          "#ItemType": "ItemType",
          "#Name": "Name",
          "#LastName": "LastName",
          "#Phone": "Phone",
        },
      }),
    );
    const item = Item as PatientItem | undefined;
    return item?.ItemType === PATIENT_ITEM_TYPE
      ? { name: item.Name, lastName: item.LastName, phone: item.Phone }
      : undefined;
  }

  async countMembers(clinicId: ULID): Promise<number> {
    // Bajo `CLINIC#<id>` sólo están las memberships directas de la sede: las
    // heredadas de la organización no cuentan, como en el api de Railway.
    const items = await queryAllPages<{ ItemType: string }>(this.client, {
      TableName: this.tableName,
      IndexName: CLINIC_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND begins_with(#GSI1SK, :prefix)",
      ProjectionExpression: "#ItemType",
      ExpressionAttributeNames: {
        "#GSI1PK": "GSI1PK",
        "#GSI1SK": "GSI1SK",
        "#ItemType": "ItemType",
      },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":prefix": memberGsi1Sk(""),
      },
    });
    return items.filter(({ ItemType }) => ItemType === MEMBERSHIP_ITEM_TYPE)
      .length;
  }
}
