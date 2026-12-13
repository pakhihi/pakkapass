import { defineBackend } from '@aws-amplify/backend';
import { RemovalPolicy, Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { auth } from './auth/resource';
import { storage } from './storage/resource';
import { api } from './functions/api/resource';
import { gate } from './functions/gate/resource';

const backend = defineBackend({ auth, storage, api, gate });

// ---------- Data: DynamoDB (on-demand) + KMS pass-signing key ----------
const dataStack = backend.createStack('PakkaData');

const table = (id: string, pk: string, sk?: string) =>
  new dynamodb.Table(dataStack, id, {
    partitionKey: { name: pk, type: dynamodb.AttributeType.STRING },
    sortKey: sk ? { name: sk, type: dynamodb.AttributeType.STRING } : undefined,
    billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    removalPolicy: RemovalPolicy.DESTROY, // hackathon project: tear down cleanly
  });

const users = table('Users', 'userId');
const sessions = table('Sessions', 'sessionId');
sessions.addGlobalSecondaryIndex({
  indexName: 'byFaculty',
  partitionKey: { name: 'assignedFacultyId', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'scheduledStart', type: dynamodb.AttributeType.NUMBER },
});
sessions.addGlobalSecondaryIndex({
  indexName: 'byDept',
  partitionKey: { name: 'dept', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'scheduledStart', type: dynamodb.AttributeType.NUMBER },
});
const presence = table('Presence', 'sessionId', 'userId');
presence.addGlobalSecondaryIndex({
  indexName: 'byUser',
  partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'sessionId', type: dynamodb.AttributeType.STRING },
});
const events = table('Events', 'sessionId', 'sk');
events.addGlobalSecondaryIndex({
  indexName: 'byUser',
  partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'ts', type: dynamodb.AttributeType.NUMBER },
});

// Root of trust for passes. The private key never leaves KMS; kiosks verify offline with the public key.
const passKey = new kms.Key(dataStack, 'PassSigningKey', {
  keySpec: kms.KeySpec.ECC_NIST_P256,
  keyUsage: kms.KeyUsage.SIGN_VERIFY,
  description: 'Pakka Pass certificate signing key',
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: Duration.days(7),
});

// ---------- Storage: delete gate captures after 7 days ----------
const { cfnBucket, bucket } = { ...backend.storage.resources.cfnResources, bucket: backend.storage.resources.bucket };
cfnBucket.lifecycleConfiguration = {
  rules: [{ id: 'expire-gate-captures', prefix: 'captures/', status: 'Enabled', expirationInDays: 7 }],
};
// The browser uploads face photos straight to S3 with a presigned PUT.
cfnBucket.corsConfiguration = {
  corsRules: [{ allowedMethods: ['PUT', 'GET'], allowedOrigins: ['*'], allowedHeaders: ['*'], maxAge: 3000 }],
};

// ---------- Functions: env + least-privilege grants ----------
const apiFn = backend.api.resources.lambda;
const gateFn = backend.gate.resources.lambda;

for (const fn of [backend.api, backend.gate]) {
  fn.addEnvironment('USERS_TABLE', users.tableName);
  fn.addEnvironment('SESSIONS_TABLE', sessions.tableName);
  fn.addEnvironment('PRESENCE_TABLE', presence.tableName);
  fn.addEnvironment('EVENTS_TABLE', events.tableName);
  fn.addEnvironment('FILES_BUCKET', bucket.bucketName);
  fn.addEnvironment('PASS_KEY_ID', passKey.keyArn);
}

// api: profile, sessions, dashboard reads, pass certificates
users.grantReadWriteData(apiFn);
sessions.grantReadWriteData(apiFn);
presence.grantReadData(apiFn);
events.grantReadData(apiFn);
passKey.grant(apiFn, 'kms:Sign', 'kms:GetPublicKey');
apiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['rekognition:DetectFaces'], resources: ['*'] }));

// gate: verify pass, compare faces, write presence + events, open/close class
users.grantReadData(gateFn);
sessions.grantReadWriteData(gateFn);
presence.grantReadWriteData(gateFn);
events.grantWriteData(gateFn);
passKey.grant(gateFn, 'kms:GetPublicKey');
gateFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['rekognition:CompareFaces'], resources: ['*'] }));

// ---------- HTTP API (Cognito JWT on every route) ----------
const apiStack = backend.createStack('PakkaApi');
const { userPool, userPoolClient } = backend.auth.resources;

const httpApi = new apigwv2.HttpApi(apiStack, 'PakkaHttpApi', {
  apiName: 'pakka-pass-api',
  corsPreflight: {
    allowOrigins: ['*'], // bearer-token auth, no cookies; tighten to the Amplify domain once known
    allowMethods: [apigwv2.CorsHttpMethod.ANY],
    allowHeaders: ['authorization', 'content-type'],
    maxAge: Duration.hours(1),
  },
  defaultAuthorizer: new HttpUserPoolAuthorizer('CognitoAuth', userPool, { userPoolClients: [userPoolClient] }),
});

const apiInt = new HttpLambdaIntegration('ApiInt', apiFn);
const gateInt = new HttpLambdaIntegration('GateInt', gateFn);
const M = apigwv2.HttpMethod;
const routes: [string, apigwv2.HttpMethod[], HttpLambdaIntegration][] = [
  ['/me', [M.GET, M.PUT], apiInt],
  ['/me/photo-url', [M.POST], apiInt],
  ['/me/photo-confirm', [M.POST], apiInt],
  ['/me/attendance', [M.GET], apiInt],
  ['/pass/pubkey', [M.GET], apiInt],
  ['/pass/cert', [M.POST], apiInt],
  ['/users', [M.GET], apiInt],
  ['/sessions', [M.GET, M.POST], apiInt],
  ['/sessions/{id}', [M.GET], apiInt],
  ['/sessions/{id}/dashboard', [M.GET], apiInt],
  ['/sessions/{id}/close', [M.POST], apiInt],
  ['/gate/scan', [M.POST], gateInt],
];
for (const [path, methods, integration] of routes) httpApi.addRoutes({ path, methods, integration });

const stage = httpApi.defaultStage!.node.defaultChild as apigwv2.CfnStage;
stage.defaultRouteSettings = { throttlingRateLimit: 50, throttlingBurstLimit: 100 };

// No guest (unauthenticated) identities.
backend.auth.resources.cfnResources.cfnIdentityPool.allowUnauthenticatedIdentities = false;

backend.addOutput({ custom: { apiUrl: httpApi.apiEndpoint, region: apiStack.region } });
