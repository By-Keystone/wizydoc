import type { APIRequestContext, Page } from "@playwright/test";
import { FAKE_BACKEND_URL } from "../support/env";
import { reachScheduleStepServerless } from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Las páginas de Usuarios con `serverless`
// (docs/features/usuarios-serverless/plan.md). El falso backend responde el
// dueño del onboarding y una recepcionista invitada, Rosa Quispe, con la
// invitación pendiente.

async function finishOnboarding(page: Page, email: string) {
  await reachScheduleStepServerless(page, email);
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: "Lo hago después" }).click(),
  ]);
  await page.waitForURL(/\/dashboard$/);
}

const clinicUsersOf = (email: string) =>
  `/account/account-${email}/clinic/clinic-${email}/users`;
const organizationUsersOf = (email: string) =>
  `/account/account-${email}/organization/org-${email}/users`;

async function requestedPaths(request: APIRequestContext, email: string) {
  const response = await request.get(
    `${FAKE_BACKEND_URL}/__requests?email=${encodeURIComponent(email)}`,
  );
  const recorded: { path: string }[] = await response.json();
  return recorded.map(({ path }) => path);
}

test("el administrador ve los usuarios de su sede, con su rol, desde backend-infra", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("usuariossede");
  await finishOnboarding(page, email);

  await page.goto(clinicUsersOf(email));

  await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible();
  await expect(
    page.getByText("Personas con acceso a Sede Miraflores.", { exact: true }),
  ).toBeVisible();
  const ownRow = page.getByRole("row").filter({ hasText: email });
  await expect(ownRow.getByText("Tú", { exact: true })).toBeVisible();
  await expect(ownRow.getByText("Médico", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Rosa Quispe" }),
  ).toBeVisible();
  expect(await requestedPaths(request, email)).toContain(
    `/api/clinics/clinic-${encodeURIComponent(email)}/users`,
  );
});

test("el administrador ve a las personas de la organización con sus accesos y la invitación pendiente", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("usuariosorg");
  await finishOnboarding(page, email);

  await page.goto(organizationUsersOf(email));

  await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible();
  const ownRow = page.getByRole("row").filter({ hasText: email });
  await expect(ownRow.getByText("Tú", { exact: true })).toBeVisible();
  const reception = page.getByRole("row").filter({ hasText: "Rosa Quispe" });
  await expect(reception.getByText("Invitación pendiente")).toBeVisible();
  await expect(reception.getByText("Sede Miraflores")).toBeVisible();
  expect(await requestedPaths(request, email)).toContain(
    `/api/organizations/org-${encodeURIComponent(email)}/users`,
  );
});

test("mientras backend-infra no invita, las dos páginas no ofrecen «Invitar usuario» ni la columna «Especialidades»", async ({
  page,
}) => {
  const email = uniqueEmail("usuariossininvitar");
  await finishOnboarding(page, email);

  for (const path of [clinicUsersOf(email), organizationUsersOf(email)]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Invitar usuario" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("columnheader", { name: "Especialidades" }),
    ).toHaveCount(0);
  }
});
