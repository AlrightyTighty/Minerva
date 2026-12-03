import { describe, expect, it, vi } from "vitest";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { IdentitiesRepository } from "../../src/repositories/identities.repository.js";

const identity = {
  provider: "google",
  subject: "110169484474386276334",
  userId: "u1",
  email: "ada@gmail.com",
  createdAt: "2026-12-03T12:00:00.000Z",
};

function createRepository(send: ReturnType<typeof vi.fn>) {
  return new IdentitiesRepository({ send } as unknown as DynamoDBDocumentClient, "table");
}

describe("IdentitiesRepository", () => {
  it("reads a link by provider and the provider's id for the person, without the key attributes", async () => {
    const send = vi.fn().mockResolvedValue({
      Item: { PK: "IDENTITY#google#110169484474386276334", SK: "IDENTITY", ...identity },
    });

    await expect(createRepository(send).get("google", "110169484474386276334")).resolves.toEqual(identity);
    expect(send.mock.calls[0][0].input).toMatchObject({
      TableName: "table",
      Key: { PK: "IDENTITY#google#110169484474386276334", SK: "IDENTITY" },
    });
  });

  it("returns undefined for someone who has never signed in with that provider", async () => {
    const send = vi.fn().mockResolvedValue({});

    await expect(createRepository(send).get("microsoft", "sub-1")).resolves.toBeUndefined();
  });

  it("reads consistently, so a link made a moment ago by a racing sign-in is seen", async () => {
    const send = vi.fn().mockResolvedValue({});

    await createRepository(send).get("google", "sub-1");

    expect(send.mock.calls[0][0].input.ConsistentRead).toBe(true);
  });
});
