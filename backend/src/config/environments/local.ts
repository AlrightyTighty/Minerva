import type { AppConfig } from "../types.js";

export const localConfig: AppConfig = {
  env: "local",
  port: 3000,
  logLevel: "debug",
  aws: {
    region: "us-east-2",
  },
  dynamodb: {
    tableName: "minerva-local",
  },
  s3: {
    rawBucket: process.env.RAW_BUCKET ?? "minerva-local-raw",
    processedBucket: process.env.PROCESSED_BUCKET ?? "minerva-local-processed",
  },
  sqs: {
    // unset by default: a local run has no ingest job to receive anything
    ingestQueueUrl: process.env.INGEST_QUEUE_URL ?? "",
  },
  auth: {
    issuer: "minerva-api",
    audience: "minerva-app",
    accessTokenTtlSeconds: 15 * 60,
    // the same app registrations as production, so a token from the iOS app works against a local API too
    oauth: {
      googleClientId:
        process.env.GOOGLE_CLIENT_ID ?? "951212059205-bd3vg171kgug4ephnndqph72doghimlr.apps.googleusercontent.com",
      microsoftClientId: process.env.MICROSOFT_CLIENT_ID ?? "05bb9039-dc7a-44e7-a85f-74481d6eba4e",
    },
  },
  bedrock: {
    knowledgeBaseId: process.env.KNOWLEDGE_BASE_ID ?? "",
    chatModelId: process.env.CHAT_MODEL_ID ?? "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
    matchModelId: process.env.MATCH_MODEL_ID ?? "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    workPlanModelId: process.env.WORK_PLAN_MODEL_ID ?? "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
  },
};
