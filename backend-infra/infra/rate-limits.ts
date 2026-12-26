import type * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import { Construct } from "constructs";
import { INVALID_REQUEST, TOO_MANY_ATTEMPTS } from "../src/http/messages";

// Las rutas del link de autogestión (docs/spec/manage-link-corrections).
const MANAGE_LINK_PATH = "/api/booking/manage";
export const MANAGE_LINK_REQUESTS_PER_MINUTE = 30;
// Platform llama desde su servidor: la IP de origen es siempre la suya, y la
// del paciente llega en este header (platform/src/lib/api/backend/request.ts).
// Es fiable porque el borde de platform lo sobrescribe, y quien llama sin
// pasar por platform no tiene la clave: el gateway le responde 403.
const PATIENT_IP_HEADER = "x-real-ip";
const TOO_MANY_ATTEMPTS_BODY = "tooManyAttempts";
const INVALID_REQUEST_BODY = "invalidRequest";

// Sin muestras: guardarían la clave de platform, los tokens de sesión y la IP
// del paciente. Para ver qué bloquea, alcanzan las métricas.
const visibility = (metricName: string) => ({
  cloudWatchMetricsEnabled: true,
  metricName,
  sampledRequestsEnabled: false,
});

// Las rutas del link, escritas como sea (%6D, //, mayúsculas).
const manageLinkPath = {
  byteMatchStatement: {
    fieldToMatch: { uriPath: {} },
    positionalConstraint: "STARTS_WITH",
    searchString: MANAGE_LINK_PATH,
    textTransformations: [
      { priority: 0, type: "URL_DECODE" },
      { priority: 1, type: "NORMALIZE_PATH" },
      { priority: 2, type: "LOWERCASE" },
    ],
  },
};

export interface RateLimitsProps {
  api: apigateway.RestApi;
}

/**
 * Los límites por IP, con AWS WAF delante de la etapa: corta antes de invocar
 * la Lambda y no necesita ítems en la tabla. API Gateway sólo limita por
 * clave, y todos los pacientes pasan por la de platform.
 */
export class RateLimits extends Construct {
  constructor(scope: Construct, id: string, { api }: RateLimitsProps) {
    super(scope, id);

    const webAcl = new wafv2.CfnWebACL(this, "WebAcl", {
      scope: "REGIONAL",
      defaultAction: { allow: {} },
      visibilityConfig: visibility("ApiRateLimits"),
      customResponseBodies: {
        [TOO_MANY_ATTEMPTS_BODY]: {
          contentType: "APPLICATION_JSON",
          content: JSON.stringify({ message: TOO_MANY_ATTEMPTS }),
        },
        [INVALID_REQUEST_BODY]: {
          contentType: "APPLICATION_JSON",
          content: JSON.stringify({ message: INVALID_REQUEST }),
        },
      },
      rules: [
        {
          // Sin la IP del paciente, WAF no aplica el límite: si platform
          // dejara de mandarla, las rutas quedarían sin límite y sin aviso. Así
          // falla cerrado, y el error se nota.
          name: "ManageLinkWithoutPatientIp",
          priority: 0,
          action: {
            block: {
              customResponse: {
                responseCode: 400,
                customResponseBodyKey: INVALID_REQUEST_BODY,
              },
            },
          },
          visibilityConfig: visibility("ManageLinkWithoutPatientIp"),
          statement: {
            andStatement: {
              statements: [
                manageLinkPath,
                {
                  notStatement: {
                    statement: {
                      sizeConstraintStatement: {
                        // CDK no traduce este objeto: va tal cual a
                        // CloudFormation, que pide `Name` con mayúscula.
                        fieldToMatch: {
                          singleHeader: { Name: PATIENT_IP_HEADER },
                        },
                        comparisonOperator: "GT",
                        size: 0,
                        textTransformations: [{ priority: 0, type: "NONE" }],
                      },
                    },
                  },
                },
              ],
            },
          },
        },
        {
          name: "ManageLinkPerIp",
          priority: 1,
          action: {
            block: {
              customResponse: {
                responseCode: 429,
                customResponseBodyKey: TOO_MANY_ATTEMPTS_BODY,
              },
            },
          },
          visibilityConfig: visibility("ManageLinkPerIp"),
          statement: {
            rateBasedStatement: {
              limit: MANAGE_LINK_REQUESTS_PER_MINUTE,
              evaluationWindowSec: 60,
              aggregateKeyType: "FORWARDED_IP",
              // Una IP mal formada no se salta el límite: WAF le aplica la
              // regla de inmediato y responde 429.
              forwardedIpConfig: {
                headerName: PATIENT_IP_HEADER,
                fallbackBehavior: "MATCH",
              },
              scopeDownStatement: manageLinkPath,
            },
          },
        },
      ],
    });

    new wafv2.CfnWebACLAssociation(this, "StageAssociation", {
      resourceArn: api.deploymentStage.stageArn,
      webAclArn: webAcl.attrArn,
    });
  }
}
