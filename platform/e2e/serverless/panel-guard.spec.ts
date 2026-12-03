import type { Page } from "@playwright/test";
import {
  reachPlanStepServerless,
  reachScheduleStepServerless,
} from "../support/serverless-sign-up";
import { expect, test } from "../support/test";
import { uniqueEmail } from "../support/users";

// Las pantallas de adentro del panel todavía usan el api viejo y muestran su
// error con `serverless` (D-4 de docs/features/panel-guard/plan.md): las
// pruebas miran sólo el menú lateral, que pinta el layout.

async function finishOnboarding(page: Page, email: string) {
  await reachScheduleStepServerless(page, email);
  await Promise.all([
    page.waitForResponse((candidate) =>
      (candidate.headers()["x-action-redirect"] ?? "").includes("/dashboard"),
    ),
    page.getByRole("button", { name: "Lo hago después" }).click(),
  ]);
}

const accountPathOf = (email: string) => `/account/account-${email}`;
const clinicPathOf = (email: string) =>
  `${accountPathOf(email)}/clinic/clinic-${email}`;
const organizationPathOf = (email: string) =>
  `${accountPathOf(email)}/organization/org-${email}`;

async function openSelect(page: Page, email: string) {
  await page.goto(`${accountPathOf(email)}/select?switch`);
}

const sidebar = (page: Page) => page.getByRole("complementary");

test("«Entrar» en la sede lleva a su panel, con el nombre de la sede y los enlaces de quien atiende", async ({
  page,
}) => {
  const email = uniqueEmail("panelsede");
  await finishOnboarding(page, email);
  await openSelect(page, email);

  await page
    .getByRole("listitem")
    .getByRole("button", { name: "Entrar" })
    .click();

  await page.waitForURL((url) =>
    decodeURIComponent(url.pathname).startsWith(clinicPathOf(email)),
  );
  await expect(sidebar(page).getByText("Sede Miraflores")).toBeVisible();
  for (const name of ["Inicio", "Configuración", "Pacientes", "Usuarios"]) {
    await expect(sidebar(page).getByRole("link", { name })).toBeVisible();
  }
  await expect(sidebar(page).getByRole("link", { name: "Sedes" })).toHaveCount(
    0,
  );
});

test("«Entrar» en la organización lleva a su panel, con su menú lateral", async ({
  page,
}) => {
  const email = uniqueEmail("panelorg");
  await finishOnboarding(page, email);
  await openSelect(page, email);

  await page.locator("summary").getByRole("button", { name: "Entrar" }).click();

  await page.waitForURL((url) =>
    decodeURIComponent(url.pathname).startsWith(organizationPathOf(email)),
  );
  await expect(
    sidebar(page).getByRole("link", { name: "Sedes" }),
  ).toBeVisible();
});

test("una sede que no está en la lista lleva a «Elige dónde entrar» con ?switch", async ({
  page,
}) => {
  const email = uniqueEmail("panelajena");
  await finishOnboarding(page, email);

  await page.goto(`${accountPathOf(email)}/clinic/clinic-de-otra-cuenta`);

  await page.waitForURL(/\/select\?switch=1$/);
  expect(decodeURIComponent(page.url())).toContain(
    `${accountPathOf(email)}/select`,
  );
});

test("una sede abierta con la URL de organización lleva a la URL de sede", async ({
  page,
}) => {
  const email = uniqueEmail("paneltipo");
  await finishOnboarding(page, email);

  await page.goto(`${accountPathOf(email)}/organization/clinic-${email}`);

  await page.waitForURL((url) =>
    decodeURIComponent(url.pathname).startsWith(clinicPathOf(email)),
  );
});

test("con una sesión que el backend ya no acepta, el guard lleva a /login con callbackUrl", async ({
  page,
  context,
}) => {
  const email = uniqueEmail("panelsinsesion");
  await finishOnboarding(page, email);
  // Con un ID token, el middleware deja pasar y quien decide es el guard:
  // `GET /api/me` responde 401 a un token que el falso backend no emitió.
  await context.clearCookies();
  await context.addCookies([
    {
      name: "session_id_token",
      value: "token-que-no-emitio-el-backend",
      url: page.url(),
    },
  ]);

  await page.goto(`${clinicPathOf(email)}/dashboard`);

  await page.waitForURL(/\/login\?/);
  expect(
    decodeURIComponent(
      new URL(page.url()).searchParams.get("callbackUrl") ?? "",
    ),
  ).toContain(clinicPathOf(email));
});

test("con el onboarding a medias, abrir el panel lleva a /onboarding", async ({
  page,
}) => {
  const email = uniqueEmail("panelamedias");
  await reachPlanStepServerless(page, email);

  await page.goto(`${clinicPathOf(email)}/dashboard`);

  await page.waitForURL(/\/onboarding$/);
});

test("«Cerrar sesión» del menú lateral cierra la sesión y lleva a /login", async ({
  page,
}) => {
  const email = uniqueEmail("panelsalir");
  await finishOnboarding(page, email);
  await page.goto(`${clinicPathOf(email)}/dashboard`);
  // Los errores de Inicio abren el aviso de `next dev`, que tapa el menú y no
  // existe en producción.
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });

  await sidebar(page)
    .getByRole("button", { name: /^Tu cuenta:/ })
    .click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();

  await page.waitForURL(/\/login$/);
});
