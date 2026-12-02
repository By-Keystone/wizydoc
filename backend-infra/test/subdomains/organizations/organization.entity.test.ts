import assert from "node:assert/strict";
import { test } from "node:test";
import { createOwnerOrganization } from "../../../src/subdomains/organizations/domain/organization.entity";

const OWNER_ID = "01M6MSQWFCK15Q3X04AQEQ0SFY";
const ACCOUNT_ID = "01M6MSQWFCK15Q3X04AQEQ0S8Q";

test("la organización y su primera sede llevan el nombre del consultorio, y la sede, la dirección", () => {
  const { organization, clinic } = createOwnerOrganization({
    ownerUserId: OWNER_ID,
    accountId: ACCOUNT_ID,
    name: "Consultorio Ana",
    address: "Av. Arequipa 123",
    specialty: "Pediatría",
  });

  assert.equal(organization.name, "Consultorio Ana");
  assert.equal(organization.accountId, ACCOUNT_ID);
  assert.equal(clinic.name, "Consultorio Ana");
  assert.equal(clinic.address, "Av. Arequipa 123");
  assert.equal(clinic.organizationId, organization.id);
  assert.notEqual(clinic.id, organization.id);
});

test("el dueño queda como ADMIN de la organización y como DOCTOR de la sede, con su especialidad", () => {
  const { organization, clinic, memberships } = createOwnerOrganization({
    ownerUserId: OWNER_ID,
    accountId: ACCOUNT_ID,
    name: "Consultorio Ana",
    address: "Av. Arequipa 123",
    specialty: "Pediatría",
  });

  assert.deepEqual(memberships, [
    {
      userId: OWNER_ID,
      resourceId: organization.id,
      resourceType: "ORGANIZATION",
      accountId: ACCOUNT_ID,
      role: "ADMIN",
    },
    {
      userId: OWNER_ID,
      resourceId: clinic.id,
      resourceType: "CLINIC",
      accountId: ACCOUNT_ID,
      role: "DOCTOR",
      specialties: ["Pediatría"],
    },
  ]);
});
