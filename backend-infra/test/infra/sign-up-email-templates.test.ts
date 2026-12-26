import assert from "node:assert/strict";
import { test } from "node:test";
import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { SignUpEmailTemplates } from "../../infra/sign-up-email-templates";
import { createSignUpCode } from "../../src/subdomains/users/domain/sign-up-code.entity";
import type { User } from "../../src/subdomains/users/domain/user.entity";
import {
  createPasswordReset,
  PASSWORD_RESET_LIFETIME_MINUTES,
} from "../../src/subdomains/users/domain/password-reset.entity";
import type { PersonNameVO } from "../../src/subdomains/users/domain/value-objects/person-name.vo";
import { SesPasswordResetEmails } from "../../src/subdomains/users/infrastructure/email/ses/password-reset-emails";
import type { SesSignUpEmails } from "../../src/subdomains/users/infrastructure/email/ses/sign-up-emails";
import {
  buildUser,
  capturingSes,
  emailsFor,
  TEMPLATES_STACK_NAME,
  templateDataOf,
} from "../fakes";

interface SesTemplate {
  TemplateName: string;
  SubjectPart: string;
  HtmlPart: string;
  TextPart: string;
}

type SendEmail = (emails: SesSignUpEmails, user: User) => Promise<void>;

const PLACEHOLDER = /{{\s*(\w+)\s*}}/g;

const sendAccountExists: SendEmail = (emails, user) =>
  emails.sendAccountExists(user.email);
const sendSignUpCode: SendEmail = (emails, user) =>
  emails.sendSignUpCode(createSignUpCode(user.email));

const synthesizedTemplates = (): Map<string, SesTemplate> => {
  const stack = new Stack(new App(), TEMPLATES_STACK_NAME);
  new SignUpEmailTemplates(stack, "SignUpEmailTemplates");
  const resources =
    Template.fromStack(stack).findResources("AWS::SES::Template");
  return new Map(
    Object.values(resources).map((resource) => {
      const sesTemplate: SesTemplate = resource.Properties.Template;
      return [sesTemplate.TemplateName, sesTemplate];
    }),
  );
};

const SES_TEMPLATES = synthesizedTemplates();

const fillPlaceholders = (
  content: string,
  templateData: Record<string, string>,
): string =>
  content.replace(
    PLACEHOLDER,
    (_, placeholder: string) => templateData[placeholder],
  );

const placeholdersOf = (content: string): string[] =>
  [
    ...new Set(
      [...content.matchAll(PLACEHOLDER)].map(([, placeholder]) => placeholder),
    ),
  ].sort();

const collapsedWhitespace = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

const visibleText = (html: string): string =>
  collapsedWhitespace(html.replace(/<[^>]+>/g, " "));

const buttonsOf = (html: string) =>
  [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(
    ([, href, label]) => ({ label, href }),
  );

const sendAndRender = async (sendEmail: SendEmail) => {
  const { sesClient, inputs } = capturingSes();
  const user = buildUser();

  await sendEmail(emailsFor(sesClient), user);

  const [sent] = inputs;
  const sesTemplate = SES_TEMPLATES.get(
    sent.Content?.Template?.TemplateName ?? "",
  );
  assert.ok(sesTemplate, "el adaptador usa una plantilla que el stack no crea");
  const templateData = templateDataOf(sent);
  return {
    sesTemplate,
    templateData,
    html: fillPlaceholders(sesTemplate.HtmlPart, templateData),
    text: fillPlaceholders(sesTemplate.TextPart, templateData),
  };
};

const assertSaysInBothParts = (
  email: { html: string; text: string },
  paragraphs: string[],
) => {
  const htmlText = visibleText(email.html);
  const plainText = collapsedWhitespace(email.text);
  for (const paragraph of paragraphs) {
    assert.ok(htmlText.includes(paragraph), `HTML: ${paragraph}`);
    assert.ok(plainText.includes(paragraph), `texto: ${paragraph}`);
  }
};

test("el aviso a un correo con cuenta dice el texto de la spec, con los botones para iniciar sesión y cambiar la contraseña", async () => {
  const email = await sendAndRender(sendAccountExists);

  assert.equal(
    email.sesTemplate.SubjectPart,
    "Intentaron crear una cuenta con tu correo",
  );
  assertSaysInBothParts(email, [
    "Alguien intentó crear una cuenta en WizyDoc con este correo. Ya tienes una cuenta con él.",
    "Si fuiste tú, inicia sesión:",
    "Si no fuiste tú, te recomendamos cambiar tu contraseña:",
  ]);
  assert.deepEqual(buttonsOf(email.html), [
    { label: "Iniciar sesión", href: "https://app.wizydoc.app/login" },
    {
      label: "Cambiar contraseña",
      href: "https://app.wizydoc.app/forgot-password",
    },
  ]);
  assert.ok(email.text.includes("https://app.wizydoc.app/login"));
  assert.ok(email.text.includes("https://app.wizydoc.app/forgot-password"));
});

test("el correo del código dice el texto de la spec, con el código y el plazo de 10 minutos, sin botones", async () => {
  const email = await sendAndRender(sendSignUpCode);

  assert.equal(
    email.sesTemplate.SubjectPart,
    "Tu código para crear tu cuenta en WizyDoc",
  );
  assertSaysInBothParts(email, [
    "Hola,",
    "Tu código para crear tu cuenta en WizyDoc es:",
    email.templateData.code,
    "Vence en 10 minutos. Si no pediste crear una cuenta, ignora este correo.",
  ]);
  assert.match(email.templateData.code, /^\d{6}$/);
  assert.deepEqual(buttonsOf(email.html), []);
});

test("cada plantilla usa exactamente los datos que manda el adaptador, en el HTML y en el texto", async () => {
  for (const sendEmail of [sendAccountExists, sendSignUpCode]) {
    const { sesTemplate, templateData, html, text } =
      await sendAndRender(sendEmail);
    const sentKeys = Object.keys(templateData).sort();
    const templateName = sesTemplate.TemplateName;

    assert.deepEqual(
      placeholdersOf(sesTemplate.HtmlPart),
      sentKeys,
      templateName,
    );
    assert.deepEqual(
      placeholdersOf(sesTemplate.TextPart),
      sentKeys,
      templateName,
    );
    assert.ok(visibleText(html).startsWith("Hola,"), templateName);
    assert.ok(text.startsWith("Hola,"), templateName);
  }
});

// docs/spec/password-reset: el correo de hoy, con el enlace en el fragmento.
const renderPasswordReset = async (givenName: PersonNameVO | undefined) => {
  const { sesClient, inputs } = capturingSes();
  const user = buildUser();
  const reset = createPasswordReset(user.id);
  await new SesPasswordResetEmails(sesClient, {
    fromAddress: "WizyDoc <no-reply@wizydoc.app>",
    frontendUrl: "https://app.wizydoc.app/",
    templateName: `${TEMPLATES_STACK_NAME}-password-reset`,
  }).sendPasswordReset({ email: user.email, givenName, token: reset.token });

  const [sent] = inputs;
  const sesTemplate = SES_TEMPLATES.get(
    sent.Content?.Template?.TemplateName ?? "",
  );
  assert.ok(sesTemplate);
  const templateData = templateDataOf(sent);
  return {
    sent,
    reset,
    sesTemplate,
    templateData,
    html: fillPlaceholders(sesTemplate.HtmlPart, templateData),
    text: fillPlaceholders(sesTemplate.TextPart, templateData),
  };
};

test("el correo para recuperar la contraseña lleva el enlace en el fragmento, dura 1 hora y usa exactamente los datos que manda el adaptador", async () => {
  const email = await renderPasswordReset("Ana" as PersonNameVO);
  // La plantilla dice «1 hora»: si cambia la duración, falla aquí.
  assert.equal(PASSWORD_RESET_LIFETIME_MINUTES, 60);

  assert.deepEqual(email.sent.Destination?.ToAddresses, ["ana@clinica.pe"]);
  assert.equal(
    email.sesTemplate.SubjectPart,
    "Crea tu contraseña nueva de WizyDoc",
  );
  const keys = Object.keys(email.templateData).sort();
  assert.deepEqual(placeholdersOf(email.sesTemplate.HtmlPart), keys);
  assert.deepEqual(placeholdersOf(email.sesTemplate.TextPart), keys);
  const resetUrl = `https://app.wizydoc.app/reset-password#token=${email.reset.token}`;
  assert.deepEqual(buttonsOf(email.html), [
    { label: "Crear contraseña nueva", href: resetUrl },
  ]);
  assert.ok(email.text.includes(resetUrl));
  assertSaysInBothParts(email, [
    "Hola Ana,",
    "El enlace vence en 1 hora y sirve una sola vez.",
    "Si no lo pediste, ignora este correo; tu contraseña no cambia.",
  ]);
});

test("sin nombre todavía, el correo para recuperar la contraseña saluda con «Hola,»", async () => {
  const email = await renderPasswordReset(undefined);

  assert.ok(visibleText(email.html).startsWith("Hola,"));
  assert.ok(email.text.startsWith("Hola,"));
});
