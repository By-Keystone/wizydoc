import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  type QueryCommandOutput,
} from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  accountPk,
  NO_SORT_KEY,
  patientPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type {
  IPatientRecords,
  PatientAppointment,
  PatientRecord,
  PatientSummary,
} from "../../../domain/repository/patient-records.repository";
import {
  APPOINTMENT_ITEM_TYPE,
  type AppointmentDynamoDBSchema,
  PATIENT_ITEM_TYPE,
  type PatientDynamoDBSchema,
} from "./appointment.schema";

const ACCOUNT_INDEX = "GSI1";
const PATIENT_INDEX = "GSI2";
const APPOINTMENT_KEY_PREFIX = "APPOINTMENT#";
// Una página chica: el médico con una sede, el foco, sólo necesita la primera.
const PATIENTS_PER_PAGE = 50;

type SummaryItem = Pick<
  PatientDynamoDBSchema,
  | "ItemType"
  | "Id"
  | "Name"
  | "LastName"
  | "Email"
  | "Phone"
  | "DocumentType"
  | "DocumentNumber"
  | "BirthDate"
>;

export class DynamoDBPatientRecords implements IPatientRecords {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async *accountPatients(
    accountId: ULID,
    before?: ULID,
  ): AsyncIterable<PatientSummary> {
    // GSI1 de la ficha: `ACCOUNT#<cuenta>` y `PATIENT#<ulid>`. Bajo la misma
    // partición está también la organización: se acota al prefijo y se revisa
    // `ItemType`. Con `before`, desde la anterior (`BETWEEN` incluye el borde).
    const range = before
      ? {
          condition: "GSI1PK = :account AND GSI1SK BETWEEN :prefix AND :before",
          values: { ":before": patientPk(before) },
        }
      : {
          condition: "GSI1PK = :account AND begins_with(GSI1SK, :prefix)",
          values: {},
        };
    let startKey: QueryCommandOutput["LastEvaluatedKey"];
    do {
      const { Items = [], LastEvaluatedKey } = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: ACCOUNT_INDEX,
          KeyConditionExpression: range.condition,
          ProjectionExpression:
            "ItemType, Id, #Name, LastName, Email, Phone, DocumentType, DocumentNumber, BirthDate",
          ExpressionAttributeNames: { "#Name": "Name" },
          ExpressionAttributeValues: {
            ":account": accountPk(accountId),
            ":prefix": patientPk(""),
            ...range.values,
          },
          ScanIndexForward: false,
          Limit: PATIENTS_PER_PAGE,
          ...(startKey ? { ExclusiveStartKey: startKey } : {}),
        }),
      );
      for (const item of Items as SummaryItem[]) {
        if (item.ItemType !== PATIENT_ITEM_TYPE || item.Id === before) continue;
        yield {
          id: item.Id,
          name: item.Name,
          lastName: item.LastName,
          email: item.Email,
          phone: item.Phone,
          documentType: item.DocumentType,
          documentNumber: item.DocumentNumber,
          birthDate: item.BirthDate,
        };
      }
      startKey = LastEvaluatedKey;
    } while (startKey);
  }

  async findPatient(patientId: ULID): Promise<PatientRecord | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: patientPk(patientId), SK: NO_SORT_KEY },
      }),
    );
    const item = Item as PatientDynamoDBSchema | undefined;
    if (item?.ItemType !== PATIENT_ITEM_TYPE) return undefined;
    return {
      id: item.Id,
      accountId: item.AccountId,
      name: item.Name,
      lastName: item.LastName,
      email: item.Email,
      phone: item.Phone,
      documentType: item.DocumentType,
      documentNumber: item.DocumentNumber,
      birthDate: item.BirthDate,
      sex: item.Sex ?? null,
      emergencyContact: item.EmergencyContact ?? null,
      insurer: item.Insurer ?? null,
      bloodType: item.BloodType ?? null,
      allergies: item.Allergies ?? [],
      background: item.Background ?? null,
      medications: item.Medications ?? null,
      allergiesReviewedAt: item.AllergiesReviewedAt
        ? new Date(item.AllergiesReviewedAt)
        : null,
      updatedAt: new Date(item.UpdatedAt ?? item.CreatedAt),
      updatedBy: item.UpdatedBy ?? null,
    };
  }

  async findAppointmentsOf(patientId: ULID): Promise<PatientAppointment[]> {
    const items = await queryAllPages<
      Pick<
        AppointmentDynamoDBSchema,
        | "ItemType"
        | "Id"
        | "ClinicId"
        | "DoctorUserId"
        | "Specialty"
        | "DurationMinutes"
        | "OrganizationId"
        | "Status"
        | "ScheduledAt"
      >
    >(this.client, {
      TableName: this.tableName,
      IndexName: PATIENT_INDEX,
      KeyConditionExpression:
        "GSI2PK = :patient AND begins_with(GSI2SK, :prefix)",
      ProjectionExpression:
        "ItemType, Id, ClinicId, DoctorUserId, Specialty, DurationMinutes, OrganizationId, #Status, ScheduledAt",
      ExpressionAttributeNames: { "#Status": "Status" },
      ExpressionAttributeValues: {
        ":patient": patientPk(patientId),
        ":prefix": APPOINTMENT_KEY_PREFIX,
      },
    });
    return items
      .filter(({ ItemType }) => ItemType === APPOINTMENT_ITEM_TYPE)
      .map((item) => ({
        id: item.Id,
        clinicId: item.ClinicId,
        doctorUserId: item.DoctorUserId,
        specialty: item.Specialty,
        durationMinutes: item.DurationMinutes,
        organizationId: item.OrganizationId,
        status: item.Status,
        scheduledAt: new Date(item.ScheduledAt),
      }));
  }
}
