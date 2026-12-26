import assert from "node:assert/strict";
import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { BackendStack } from "../../infra/backend-stack";

const SKIP_BUNDLING = { "aws:cdk:bundling-stacks": [] };

const synthesize = () =>
  Template.fromStack(
    new BackendStack(new App({ context: SKIP_BUNDLING }), "RateLimitsTest", {
      env: { account: "111111111111", region: "us-east-2" },
      hostedZoneId: "Z0000000000000000000",
      zoneName: "wizydoc.app",
      apiDomainName: "api.wizydoc.app",
      frontendUrl: "https://app.wizydoc.app",
      emailFrom: "WizyDoc <no-reply@wizydoc.app>",
      termsAcceptanceRequired: false,
    }),
  );

const webAclOf = (template: Template) => {
  const [webAcl, ...others] = Object.values(
    template.findResources("AWS::WAFv2::WebACL"),
  );
  assert.equal(others.length, 0);
  return webAcl.Properties;
};

const manageLinkRule = (template: Template) => {
  const rule = webAclOf(template).Rules.find(
    ({ Name }: { Name: string }) => Name === "ManageLinkPerIp",
  );
  assert.ok(rule, "falta la regla del link");
  return rule;
};

test("con más de 30 pedidos en un minuto desde una IP, las rutas del link responden 429 sin leer la cita", () => {
  const template = synthesize();
  const rule = manageLinkRule(template);

  assert.equal(rule.Statement.RateBasedStatement.Limit, 30);
  assert.equal(rule.Statement.RateBasedStatement.EvaluationWindowSec, 60);
  // WAF corta antes del gateway: la Lambda no se invoca.
  assert.deepEqual(rule.Action.Block.CustomResponse, {
    ResponseCode: 429,
    CustomResponseBodyKey: "tooManyAttempts",
  });
  assert.deepEqual(webAclOf(template).CustomResponseBodies.tooManyAttempts, {
    ContentType: "APPLICATION_JSON",
    Content: JSON.stringify({
      message: "Demasiados intentos. Intenta de nuevo en unos minutos.",
    }),
  });
});

test("el límite cuenta la IP del paciente que reenvía platform, no la del servidor de platform", () => {
  const { RateBasedStatement } = manageLinkRule(synthesize()).Statement;

  assert.equal(RateBasedStatement.AggregateKeyType, "FORWARDED_IP");
  assert.deepEqual(RateBasedStatement.ForwardedIPConfig, {
    HeaderName: "x-real-ip",
    FallbackBehavior: "MATCH",
  });
});

test("el límite sólo cuenta las rutas del link, aunque la ruta venga escrita de otra forma", () => {
  const { ByteMatchStatement } = manageLinkRule(synthesize()).Statement
    .RateBasedStatement.ScopeDownStatement;

  assert.deepEqual(ByteMatchStatement.FieldToMatch, { UriPath: {} });
  assert.equal(ByteMatchStatement.PositionalConstraint, "STARTS_WITH");
  assert.equal(ByteMatchStatement.SearchString, "/api/booking/manage");
  assert.deepEqual(
    ByteMatchStatement.TextTransformations.map(
      ({ Type }: { Type: string }) => Type,
    ),
    ["URL_DECODE", "NORMALIZE_PATH", "LOWERCASE"],
  );
});

test("el WAF deja pasar lo demás y está asociado a la etapa de la API", () => {
  const template = synthesize();

  assert.deepEqual(webAclOf(template).DefaultAction, { Allow: {} });
  assert.equal(webAclOf(template).Scope, "REGIONAL");
  const [association] = Object.values(
    template.findResources("AWS::WAFv2::WebACLAssociation"),
  );
  const [webAclId] = Object.keys(template.findResources("AWS::WAFv2::WebACL"));
  const [stageId] = Object.keys(
    template.findResources("AWS::ApiGateway::Stage"),
  );
  assert.deepEqual(association.Properties.WebACLArn, {
    "Fn::GetAtt": [webAclId, "Arn"],
  });
  const resourceArn = JSON.stringify(association.Properties.ResourceArn);
  assert.match(resourceArn, /restapis.*stages/);
  assert.ok(resourceArn.includes(`{"Ref":"${stageId}"}`), resourceArn);
});

test("un pedido al link sin la IP del paciente se bloquea con 400, antes del límite", () => {
  const template = synthesize();
  const rule = webAclOf(template).Rules.find(
    ({ Name }: { Name: string }) => Name === "ManageLinkWithoutPatientIp",
  );

  assert.equal(rule.Priority, 0);
  assert.equal(manageLinkRule(template).Priority, 1);
  assert.deepEqual(rule.Action.Block.CustomResponse, {
    ResponseCode: 400,
    CustomResponseBodyKey: "invalidRequest",
  });
  const [path, withoutIp] = rule.Statement.AndStatement.Statements;
  assert.equal(path.ByteMatchStatement.SearchString, "/api/booking/manage");
  assert.deepEqual(
    withoutIp.NotStatement.Statement.SizeConstraintStatement.FieldToMatch,
    { SingleHeader: { Name: "x-real-ip" } },
  );
});

test("WAF no guarda muestras de los pedidos: llevarían la clave, los tokens y la IP del paciente", () => {
  const webAcl = webAclOf(synthesize());

  for (const { VisibilityConfig } of [webAcl, ...webAcl.Rules]) {
    assert.equal(VisibilityConfig.SampledRequestsEnabled, false);
  }
});
