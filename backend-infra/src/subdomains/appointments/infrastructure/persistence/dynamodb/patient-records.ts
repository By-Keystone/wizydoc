import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  type QueryCommandOutput,
  UpdateCommand,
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
  PatientRecordChange,
  PatientSummary,
} from "../../../domain/repository/patient-records.repository";
import {
  APPOINTMENT_ITEM_TYPE,
  type AppointmentDynamoDBSchema,
  PATIENT_ITEM_TYPE,
  type PatientDynamoDBSchema,
} from "./appointment.schema";

// El atributo de cada campo que se edita.
const CHANGE_ATTRIBUTES = {
  name: "Name",
  lastName: "LastName",
  phone: "Phone",
  email: "Email",
  birthDate: "BirthDate",
  sex: "Sex",
  emergencyContact: "EmergencyContact",
  insurer: "Insurer",
  bloodType: "BloodType",
  allergies: "Allergies",
  background: "Background",
  medications: "Medications",
} as const satisfies Record<
  Exclude<keyof PatientRecordChange, "allergiesReview">,
  keyof PatientDynamoDBSchema
>;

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
          birthDate: item.BirthDate ?? null,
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
      birthDate: item.BirthDate ?? null,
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

  async updatePatient(
    patientId: ULID,
    accountId: ULID,
    change: PatientRecordChange,
    edit: { by: ULID; at: Date },
  ): Promise<boolean> {
    const names: Record<string, string> = {
      "#ItemType": "ItemType",
      "#AccountId": "AccountId",
      "#UpdatedAt": "UpdatedAt",
      "#UpdatedBy": "UpdatedBy",
    };
    const values: Record<string, unknown> = {
      ":type": PATIENT_ITEM_TYPE,
      ":account": accountId,
      ":at": edit.at.toISOString(),
      ":by": edit.by,
    };
    const sets = ["#UpdatedAt = :at", "#UpdatedBy = :by"];
    const removes: string[] = [];
    for (const [field, attribute] of Object.entries(CHANGE_ATTRIBUTES)) {
      const value = change[field as keyof typeof CHANGE_ATTRIBUTES];
      if (value === undefined) continue;
      names[`#${attribute}`] = attribute;
      // Un campo borrado no se guarda como null: la lectura lo da por vacío.
      if (value === null) {
        removes.push(`#${attribute}`);
      } else {
        values[`:${attribute}`] = value;
        sets.push(`#${attribute} = :${attribute}`);
      }
    }
    if (change.allergiesReview) {
      names["#AllergiesReviewedAt"] = "AllergiesReviewedAt";
      // La primera revisión se queda: if_not_exists no pisa una fecha. Nunca
      // se guarda null aquí, así que «existe» siempre es «tiene fecha».
      if (change.allergiesReview === "stamp") {
        sets.push(
          "#AllergiesReviewedAt = if_not_exists(#AllergiesReviewedAt, :at)",
        );
      } else {
        removes.push("#AllergiesReviewedAt");
      }
    }
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: patientPk(patientId), SK: NO_SORT_KEY },
          UpdateExpression: `SET ${sets.join(", ")}${removes.length ? ` REMOVE ${removes.join(", ")}` : ""}`,
          // La cuenta se compara al escribir, no sólo al leer: la ficha leída
          // antes podría no ser la misma de ahora.
          ConditionExpression: "#ItemType = :type AND #AccountId = :account",
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }
}
