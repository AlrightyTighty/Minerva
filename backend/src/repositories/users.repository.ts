import { GetCommand, TransactWriteCommand, UpdateCommand, type TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { IdentityRecord, LoginRecord, UserProfile } from "../models/items.js";
import { identityPk, identitySk, loginPk, loginSk, profileSk, userPk } from "../models/keys.js";
import { isConditionalCheckFailed } from "./dynamo-errors.js";
import { stripKeys } from "./query-helpers.js";

export class UsersRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  /**
   * Creates a user and the login they sign in with, in one transaction, so there is never a user without a way in.
   * The login is only written if its email is new, which is what makes an email unique.
   * Returns false if the email is taken, and throws if the user id is (which a ULID should never allow).
   */
  async createWithLogin(user: UserProfile, login: LoginRecord): Promise<boolean> {
    return this.createTogether(user, [this.loginPut(login)]);
  }

  /**
   * Creates a user who signs in with Google or Microsoft: the profile, a login with no password (which still keeps
   * the email to one account) and the link to the provider, in one transaction.
   * Returns false if the email or the link is taken, and throws if the user id is.
   */
  async createWithIdentity(user: UserProfile, login: LoginRecord, identity: IdentityRecord): Promise<boolean> {
    return this.createTogether(user, [
      this.loginPut(login),
      {
        Put: {
          TableName: this.tableName,
          Item: { PK: identityPk(identity.provider, identity.subject), SK: identitySk(), ...identity },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      },
    ]);
  }

  private loginPut(login: LoginRecord) {
    return {
      Put: {
        TableName: this.tableName,
        Item: { PK: loginPk(login.email), SK: loginSk(), ...login },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    };
  }

  /** Writes the profile and the other items, each only if new. False if any of the others was taken. */
  private async createTogether(user: UserProfile, others: { Put: Record<string, unknown> }[]): Promise<boolean> {
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: { PK: userPk(user.userId), SK: profileSk(), ...user },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            ...others,
          ] as NonNullable<TransactWriteCommandInput["TransactItems"]>,
        }),
      );
      return true;
    } catch (err) {
      const reasons = (err as { CancellationReasons?: { Code?: string }[] }).CancellationReasons;
      if (err instanceof Error && err.name === "TransactionCanceledException" && reasons) {
        if (reasons[0]?.Code === "ConditionalCheckFailed") {
          throw new Error(`User id collision for ${user.userId}`);
        }
        if (reasons.slice(1).some((reason) => reason?.Code === "ConditionalCheckFailed")) {
          return false;
        }
      }
      throw err;
    }
  }

  /** Sets (or with null, clears) the study preferences. Returns the updated profile, or undefined if there is no such user. */
  async update(userId: string, fields: { studyPreferences?: string | null }): Promise<UserProfile | undefined> {
    if (fields.studyPreferences === undefined) {
      throw new Error("No fields to update");
    }
    try {
      const result = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: userPk(userId), SK: profileSk() },
          UpdateExpression: "SET studyPreferences = :studyPreferences",
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeValues: { ":studyPreferences": fields.studyPreferences },
          ReturnValues: "ALL_NEW",
        }),
      );
      return result.Attributes ? stripKeys<UserProfile>(result.Attributes) : undefined;
    } catch (err) {
      if (isConditionalCheckFailed(err)) {
        return undefined;
      }
      throw err;
    }
  }

  async get(userId: string): Promise<UserProfile | undefined> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: profileSk() },
      }),
    );
    return result.Item ? stripKeys<UserProfile>(result.Item) : undefined;
  }
}
