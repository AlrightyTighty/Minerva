import { describe, expect, it } from "vitest";
import { CourseMatchUnavailableError } from "../../src/services/course-match.service.js";
import { AUTH, buildTestApp } from "../support/test-app.js";

const match = (app: ReturnType<typeof buildTestApp>["app"], payload: unknown) =>
  app.inject({ method: "POST", url: "/courses/match", headers: AUTH, payload: payload as object });

describe("POST /courses/match", () => {
  it("matches calendar item names to the caller's courses", async () => {
    const { app, services } = buildTestApp();
    services.courseMatch.matchItems.mockResolvedValue([
      { itemName: "Project 1 [CS3114-F26]", courseId: "c1" },
      { itemName: "Essay 2 draft due", courseId: null },
    ]);

    const response = await match(app, { itemNames: ["Project 1 [CS3114-F26]", "Essay 2 draft due"] });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      matches: [
        { itemName: "Project 1 [CS3114-F26]", courseId: "c1" },
        { itemName: "Essay 2 draft due", courseId: null },
      ],
    });
    expect(services.courseMatch.matchItems).toHaveBeenCalledWith("u1", ["Project 1 [CS3114-F26]", "Essay 2 draft due"]);
  });

  it("returns null, not a missing field, for an item with no match", async () => {
    const { app, services } = buildTestApp();
    services.courseMatch.matchItems.mockResolvedValue([{ itemName: "Essay 2 draft due", courseId: null }]);

    const response = await match(app, { itemNames: ["Essay 2 draft due"] });

    expect(response.json().matches[0]).toHaveProperty("courseId", null);
  });

  it("ignores fields it does not know, such as a user id", async () => {
    const { app, services } = buildTestApp();
    services.courseMatch.matchItems.mockResolvedValue([]);

    await match(app, { itemNames: ["A"], userId: "someone-else" });

    expect(services.courseMatch.matchItems).toHaveBeenCalledWith("u1", ["A"]);
  });

  it.each([
    ["no item names", {}],
    ["the old courseNames field", { courseNames: ["CS3114"] }],
    ["an empty list", { itemNames: [] }],
    ["item names that are not a list", { itemNames: "Project 1" }],
    ["an item name that is not text", { itemNames: ["Project 1", { name: "x" }] }],
    ["an empty item name", { itemNames: [""] }],
    ["an item name that is too long", { itemNames: ["x".repeat(201)] }],
    ["too many item names", { itemNames: Array.from({ length: 51 }, (_, i) => `Homework ${i}`) }],
  ])("rejects %s with 400", async (_label, payload) => {
    const { app, services } = buildTestApp();

    const response = await match(app, payload);

    expect(response.statusCode).toBe(400);
    expect(services.courseMatch.matchItems).not.toHaveBeenCalled();
  });

  it("accepts the largest allowed list", async () => {
    const { app, services } = buildTestApp();
    services.courseMatch.matchItems.mockResolvedValue([]);

    const response = await match(app, { itemNames: Array.from({ length: 50 }, (_, i) => `Homework ${i}`) });

    expect(response.statusCode).toBe(200);
  });

  it("returns 502 with a message the student can be shown when the AI is unavailable", async () => {
    const { app, services } = buildTestApp();
    services.courseMatch.matchItems.mockRejectedValue(new CourseMatchUnavailableError());

    const response = await match(app, { itemNames: ["A"] });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ message: "Course matching is unavailable right now. Please try again." });
  });
});
