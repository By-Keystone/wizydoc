import { CfnOutput, Duration, Stack } from "aws-cdk-lib";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import type * as cognito from "aws-cdk-lib/aws-cognito";
import * as events from "aws-cdk-lib/aws-events";
import * as eventsTargets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53Targets from "aws-cdk-lib/aws-route53-targets";
import { Construct } from "constructs";
import {
  RESOURCE_ID_PARAMETER,
  ROUTE_POLICY_VARIABLE,
  type RoutePolicy,
  requiresMembership,
  routePolicySchema,
} from "../src/authorization/application/authorize-request.usecase";
import { SESSION_EXPIRED } from "../src/http/messages";

const PLATFORM_REQUESTS_PER_SECOND = 100;
const PLATFORM_BURST_REQUESTS = 200;

const DISABLED_EXECUTE_API_URL_OUTPUT = "Endpoint";
const UNKNOWN_ROUTE_BODY = JSON.stringify({ message: "Not found" });
const SESSION_EXPIRED_BODY = JSON.stringify({ message: SESSION_EXPIRED });

const STAGE_REVIEW_TIMEOUT = Duration.seconds(30);
const RESOURCES_PER_PAGE = 500;

const REDEPLOY_STALE_STAGE_HANDLER = `
const {
  APIGatewayClient,
  CreateDeploymentCommand,
  GetDeploymentCommand,
  GetResourcesCommand,
  GetStageCommand,
} = require("@aws-sdk/client-api-gateway");

const client = new APIGatewayClient({});
const restApiId = process.env.REST_API_ID;
const stageName = process.env.STAGE_NAME;

const routesOf = (methodsByPath) =>
  JSON.stringify(
    Object.entries(methodsByPath)
      .flatMap(([path, methods]) =>
        Object.keys(methods ?? {}).map((method) => method + " " + path),
      )
      .sort(),
  );

const currentMethodsByPath = async () => {
  const methodsByPath = {};
  let position;
  do {
    const page = await client.send(
      new GetResourcesCommand({
        restApiId,
        embed: ["methods"],
        limit: ${RESOURCES_PER_PAGE},
        position,
      }),
    );
    for (const resource of page.items ?? []) {
      methodsByPath[resource.path] = resource.resourceMethods;
    }
    position = page.position;
  } while (position);
  return methodsByPath;
};

exports.handler = async () => {
  const { deploymentId } = await client.send(
    new GetStageCommand({ restApiId, stageName }),
  );
  const { apiSummary } = await client.send(
    new GetDeploymentCommand({ restApiId, deploymentId, embed: ["apisummary"] }),
  );
  const publishedRoutes = routesOf(apiSummary ?? {});
  if (publishedRoutes === routesOf(await currentMethodsByPath())) return;

  await client.send(new CreateDeploymentCommand({ restApiId, stageName }));
  console.log("[stage] se volvió a publicar la etapa sin las rutas quitadas", {
    previousDeploymentId: deploymentId,
  });
};
`;

const AccessLogField = apigateway.AccessLogField;

const accessLogFormat = apigateway.AccessLogFormat.custom(
  JSON.stringify({
    requestId: AccessLogField.contextRequestId(),
    requestTime: AccessLogField.contextRequestTime(),
    method: AccessLogField.contextHttpMethod(),
    status: AccessLogField.contextStatus(),
    errorType: AccessLogField.contextErrorResponseType(),
    integrationError: AccessLogField.contextIntegrationErrorMessage(),
    latencyMs: AccessLogField.contextResponseLatency(),
    integrationLatencyMs: AccessLogField.contextIntegrationLatency(),
    responseLength: AccessLogField.contextResponseLength(),
    sourceIp: AccessLogField.contextIdentitySourceIp(),
  }),
);

export interface ApiGatewayProps {
  hostedZone: route53.IHostedZone;
  domainName: string;
  userPool: cognito.IUserPool;
  platformClientId: string;
}

/**
 * Ids del camino, además de {resourceId}, que el handler de la ruta acota a la
 * cuenta de la membership (docs/spec/patient-records: la ficha de otra cuenta
 * responde 404). Agregar uno exige esa comprobación y su prueba.
 */
const SCOPED_PATH_PARAMETERS = ["patientId"] as const;

export class ApiGateway extends Construct {
  readonly api: apigateway.RestApi;
  private sessionAuthorizer?: apigateway.CognitoUserPoolsAuthorizer;
  private readonly privateRouteFunctions = new Set<lambda.Function>();

  constructor(
    scope: Construct,
    id: string,
    private readonly props: ApiGatewayProps,
  ) {
    super(scope, id);

    const certificate = new acm.Certificate(this, "Certificate", {
      domainName: props.domainName,
      validation: acm.CertificateValidation.fromDns(props.hostedZone),
    });

    const accessLogs = new logs.LogGroup(this, "AccessLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
    });

    const api = new apigateway.RestApi(this, "Api", {
      endpointTypes: [apigateway.EndpointType.REGIONAL],
      domainName: { domainName: props.domainName, certificate },
      disableExecuteApiEndpoint: true,
      defaultMethodOptions: { apiKeyRequired: true },
      cloudWatchRole: true,
      deployOptions: {
        accessLogDestination: new apigateway.LogGroupLogDestination(accessLogs),
        accessLogFormat,
      },
    });
    this.api = api;
    api.node.tryRemoveChild(DISABLED_EXECUTE_API_URL_OUTPUT);
    // API Gateway responde 403 «Missing Authentication Token» a una ruta que no
    // existe; un 404 dice lo que pasa.
    api.addGatewayResponse("UnknownRoute", {
      type: apigateway.ResponseType.MISSING_AUTHENTICATION_TOKEN,
      statusCode: "404",
      templates: { "application/json": UNKNOWN_ROUTE_BODY },
    });

    api.addGatewayResponse("SessionExpired", {
      type: apigateway.ResponseType.UNAUTHORIZED,
      statusCode: "401",
      templates: { "application/json": SESSION_EXPIRED_BODY },
    });

    const platformApiKey = api.addApiKey("PlatformApiKey");
    const platformUsagePlan = api.addUsagePlan("PlatformUsagePlan", {
      throttle: {
        rateLimit: PLATFORM_REQUESTS_PER_SECOND,
        burstLimit: PLATFORM_BURST_REQUESTS,
      },
      apiStages: [{ api, stage: api.deploymentStage }],
    });
    platformUsagePlan.addApiKey(platformApiKey);

    new route53.ARecord(this, "AliasRecord", {
      zone: props.hostedZone,
      recordName: props.domainName,
      target: route53.RecordTarget.fromAlias(
        new route53Targets.ApiGateway(api),
      ),
    });

    new CfnOutput(this, "PlatformApiKeyId", { value: platformApiKey.keyId });

    this.redeployStageWhenRoutesAreRemoved(api);
  }

  addPrivateRoute(
    path: string,
    httpMethod: string,
    routeFunction: lambda.Function,
    policy: RoutePolicy,
  ) {
    routePolicySchema.parse(policy);
    const route = `${httpMethod} /${path}`;
    if (this.privateRouteFunctions.has(routeFunction)) {
      throw new Error(
        `${route}: la Lambda ya tiene una ruta privada y su ROUTE_POLICY se pisaría.`,
      );
    }
    const pathParameters: string[] = path.match(/\{[^}]*\}/g) ?? [];
    const resourceIdParameter = `{${RESOURCE_ID_PARAMETER}}`;
    // La policy sólo comprueba {resourceId}. Otro id del camino lo tiene que
    // acotar el handler a la cuenta de la membership, así que sólo se admiten
    // los que se revisaron así, y nunca sin el recurso que los encierra.
    const scoped = SCOPED_PATH_PARAMETERS.map((name) => `{${name}}`);
    const resourceIndex = pathParameters.indexOf(resourceIdParameter);
    const isAllowed = (parameter: string, index: number) =>
      parameter === resourceIdParameter ||
      (scoped.includes(parameter) &&
        resourceIndex !== -1 &&
        index > resourceIndex);
    if (!pathParameters.every(isAllowed)) {
      throw new Error(
        `${route}: el único parámetro permitido es ${resourceIdParameter}, salvo ${SCOPED_PATH_PARAMETERS.map((name) => `{${name}}`).join(", ")} junto a él.`,
      );
    }
    if (
      pathParameters.includes(resourceIdParameter) !==
      requiresMembership(policy)
    ) {
      throw new Error(
        `${route}: ${resourceIdParameter} y la membership de la policy se declaran juntos.`,
      );
    }

    this.privateRouteFunctions.add(routeFunction);
    routeFunction.addEnvironment(ROUTE_POLICY_VARIABLE, JSON.stringify(policy));
    this.api.root
      .resourceForPath(path)
      .addMethod(httpMethod, new apigateway.LambdaIntegration(routeFunction), {
        authorizer: this.ensureSessionAuthorizer(),
      });
  }

  private ensureSessionAuthorizer() {
    if (this.sessionAuthorizer) return this.sessionAuthorizer;

    this.sessionAuthorizer = new apigateway.CognitoUserPoolsAuthorizer(
      this,
      "SessionAuthorizer",
      {
        cognitoUserPools: [this.props.userPool],
        resultsCacheTtl: Duration.seconds(0),
      },
    );
    // Con ID token, el gateway compara esta expresión con el aud: así queda fuera
    // el access token, que no lo trae, y el de cualquier otro cliente del pool.
    (
      this.sessionAuthorizer.node.defaultChild as apigateway.CfnAuthorizer
    ).identityValidationExpression = `^${this.props.platformClientId}$`;
    return this.sessionAuthorizer;
  }

  // CloudFormation crea el deployment nuevo antes de borrar las rutas quitadas,
  // que se borran en la limpieza: la etapa las seguiría publicando, contra
  // Lambdas que ya no existen. Por eso se revisa la etapa al terminar el stack.
  private redeployStageWhenRoutesAreRemoved(api: apigateway.RestApi) {
    const stack = Stack.of(this);
    const restApiArn = (resourcePath: string) =>
      stack.formatArn({
        service: "apigateway",
        account: "",
        resource: "/restapis",
        resourceName: `${api.restApiId}/${resourcePath}`,
      });

    const redeployFunction = new lambda.Function(
      this,
      "RedeployStaleStageFunction",
      {
        description:
          "After each stack update, republishes the API stage if it still serves removed routes.",
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        handler: "index.handler",
        code: lambda.Code.fromInline(REDEPLOY_STALE_STAGE_HANDLER),
        timeout: STAGE_REVIEW_TIMEOUT,
        environment: {
          REST_API_ID: api.restApiId,
          STAGE_NAME: api.deploymentStage.stageName,
        },
        logGroup: new logs.LogGroup(this, "RedeployStaleStageLogs", {
          retention: logs.RetentionDays.ONE_MONTH,
        }),
      },
    );
    redeployFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["apigateway:GET"],
        resources: [restApiArn("*")],
      }),
    );
    redeployFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["apigateway:POST"],
        resources: [restApiArn("deployments")],
      }),
    );

    new events.Rule(this, "StackUpdateComplete", {
      eventPattern: {
        source: ["aws.cloudformation"],
        detailType: ["CloudFormation Stack Status Change"],
        detail: {
          "stack-id": [stack.stackId],
          "status-details": { status: ["UPDATE_COMPLETE"] },
        },
      },
      targets: [new eventsTargets.LambdaFunction(redeployFunction)],
    });
  }
}
