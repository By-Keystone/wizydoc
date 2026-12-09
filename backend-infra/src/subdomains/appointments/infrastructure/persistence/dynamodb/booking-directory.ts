import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { ULID } from "ulid";
import {
  clinicPk,
  memberGsi1Sk,
  membershipSk,
  NO_SORT_KEY,
  scheduleGsi1Sk,
  scheduleSk,
  userPk,
} from "../../../../../dynamodb/keys";
import { queryAllPages } from "../../../../../dynamodb/query-all-pages";
import type {
  BookingClinic,
  ClinicDoctorMembership,
  DoctorName,
  IBookingDirectory,
} from "../../../application/ports/booking-directory.port";
import type { DoctorTreatment } from "../../../domain/doctor-name";
import type { ScheduleBlock } from "../../../domain/slots";

// Los esquemas de lo que se lee, con sólo los atributos que se usan. Los
// escriben `organizations`, `doctors` y `users`: contracts.test.ts comprueba
// que coinciden.

const CLINIC_ITEM_TYPE = "CLINIC";
const MEMBERSHIP_ITEM_TYPE = "MEMBERSHIP";
const SCHEDULE_ITEM_TYPE = "SCHEDULE";
const USER_ITEM_TYPE = "USER";

interface ClinicItem {
  ItemType: string;
  Id: ULID;
  Name: string;
  Address: string;
  AccountId: ULID;
  OrganizationId: ULID;
  // Hoy nadie lo escribe en backend-infra: llega con la configuración de la
  // sede (docs/spec/booking-closed-link). El PR que lo escriba en
  // `organizations` suma a contracts.test.ts un contacto que no sea nulo.
  PatientContact?: string;
}

interface MembershipItem {
  ItemType: string;
  UserId: ULID;
  Role: string;
  Specialties?: string[];
}

interface ScheduleItem {
  ItemType: string;
  UserId: ULID;
  WeeklySchedule: { DayOfWeek: number; StartTime: string; EndTime: string }[];
}

interface UserItem {
  ItemType: string;
  GivenName?: string;
  FamilyName?: string;
  Treatment?: DoctorTreatment | null;
}

/** GSI1 agrupa bajo `CLINIC#<id>` los miembros y los horarios de la sede. */
const CLINIC_INDEX = "GSI1";

export class DynamoDBBookingDirectory implements IBookingDirectory {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  // Sólo los atributos que se usan: estas Lambdas son públicas, y el ítem del
  // usuario guarda también su correo y su teléfono.
  private async getItem<Item>(
    Key: object,
    attributes: string[],
  ): Promise<Item | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key,
        ProjectionExpression: attributes.map((name) => `#${name}`).join(", "),
        ExpressionAttributeNames: Object.fromEntries(
          attributes.map((name) => [`#${name}`, name]),
        ),
      }),
    );
    return Item as Item | undefined;
  }

  private queryClinicIndex<Item>(clinicId: ULID, prefix: string) {
    return queryAllPages<Item>(this.client, {
      TableName: this.tableName,
      IndexName: CLINIC_INDEX,
      KeyConditionExpression:
        "#GSI1PK = :clinic AND begins_with(#GSI1SK, :prefix)",
      ExpressionAttributeNames: { "#GSI1PK": "GSI1PK", "#GSI1SK": "GSI1SK" },
      ExpressionAttributeValues: {
        ":clinic": clinicPk(clinicId),
        ":prefix": prefix,
      },
    });
  }

  async findClinic(clinicId: ULID): Promise<BookingClinic | undefined> {
    const item = await this.getItem<ClinicItem>(
      { PK: clinicPk(clinicId), SK: NO_SORT_KEY },
      [
        "ItemType",
        "Id",
        "Name",
        "Address",
        "AccountId",
        "OrganizationId",
        "PatientContact",
      ],
    );
    return item?.ItemType === CLINIC_ITEM_TYPE
      ? {
          id: item.Id,
          name: item.Name,
          address: item.Address,
          accountId: item.AccountId,
          organizationId: item.OrganizationId,
          patientContact: item.PatientContact ?? null,
        }
      : undefined;
  }

  async findDoctorMemberships(
    clinicId: ULID,
  ): Promise<ClinicDoctorMembership[]> {
    // Bajo `CLINIC#<id>` sólo están las memberships directas de la sede.
    const items = await this.queryClinicIndex<MembershipItem>(
      clinicId,
      memberGsi1Sk(""),
    );
    return items
      .filter(
        ({ ItemType, Role }) =>
          ItemType === MEMBERSHIP_ITEM_TYPE && Role === "DOCTOR",
      )
      .map(({ UserId, Specialties }) => ({
        userId: UserId,
        specialties: Specialties ?? [],
      }));
  }

  async findDoctorMembership(
    clinicId: ULID,
    userId: ULID,
  ): Promise<ClinicDoctorMembership | undefined> {
    const item = await this.getItem<MembershipItem>(
      { PK: userPk(userId), SK: membershipSk(clinicId) },
      ["ItemType", "UserId", "Role", "Specialties"],
    );
    return item?.ItemType === MEMBERSHIP_ITEM_TYPE && item.Role === "DOCTOR"
      ? { userId: item.UserId, specialties: item.Specialties ?? [] }
      : undefined;
  }

  async findScheduledUserIds(clinicId: ULID): Promise<ULID[]> {
    const items = await this.queryClinicIndex<ScheduleItem>(
      clinicId,
      scheduleGsi1Sk(""),
    );
    return items
      .filter(({ ItemType }) => ItemType === SCHEDULE_ITEM_TYPE)
      .map(({ UserId }) => UserId);
  }

  async findSchedule(
    clinicId: ULID,
    userId: ULID,
  ): Promise<ScheduleBlock[] | undefined> {
    const item = await this.getItem<ScheduleItem>(
      { PK: userPk(userId), SK: scheduleSk(clinicId) },
      ["ItemType", "WeeklySchedule"],
    );
    return item?.ItemType === SCHEDULE_ITEM_TYPE
      ? item.WeeklySchedule.map((block) => ({
          dayOfWeek: block.DayOfWeek,
          startTime: block.StartTime,
          endTime: block.EndTime,
        }))
      : undefined;
  }

  async findDoctorName(userId: ULID): Promise<DoctorName | undefined> {
    const item = await this.getItem<UserItem>(
      { PK: userPk(userId), SK: NO_SORT_KEY },
      ["ItemType", "GivenName", "FamilyName", "Treatment"],
    );
    if (item?.ItemType !== USER_ITEM_TYPE) return undefined;
    if (!item.GivenName || !item.FamilyName) return undefined;
    return {
      givenName: item.GivenName,
      familyName: item.FamilyName,
      treatment: item.Treatment ?? null,
    };
  }
}
