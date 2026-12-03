import { GetCommand } from "@aws-sdk/lib-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { OAuthProvider } from "../auth/id-tokens.js";
import type { IdentityRecord } from "../models/items.js";
import { identityPk, identitySk } from "../models/keys.js";
import { stripKeys } from "./query-helpers.js";

/** Reads links to Google and Microsoft. They are created together with their user, by UsersRepository.createWithIdentity. */
export class IdentitiesRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async get(provider: OAuthProvider, subject: string): Promise<IdentityRecord | undefined> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: identityPk(provider, subject), SK: identitySk() },
        // a racing first sign-in may have made the link a moment ago
        ConsistentRead: true,
      }),
    );
    return result.Item ? stripKeys<IdentityRecord>(result.Item) : undefined;
  }
}
