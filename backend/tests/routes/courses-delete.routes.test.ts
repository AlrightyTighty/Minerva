import { describe, expect, it } from "vitest";
import { CourseNotFoundError } from "../../src/services/courses.service.js";
import { AUTH, buildTestApp } from "../support/test-app.js";

describe("DELETE /courses/:courseId", () => {
  it("deletes the caller's course and answers 204", async () => {
    const { app, services } = buildTestApp();

    const response = await app.inject({ method: "DELETE", url: "/courses/c1", headers: AUTH });

    expect(response.statusCode).toBe(204);
    expect(services.courseDeletion.deleteCourse).toHaveBeenCalledWith("u1", "c1");
  });

  it("returns 404 for a course that is not the caller's", async () => {
    const { app, services } = buildTestApp();
    services.courseDeletion.deleteCourse.mockRejectedValue(new CourseNotFoundError("c9"));

    const response = await app.inject({ method: "DELETE", url: "/courses/c9", headers: AUTH });

    expect(response.statusCode).toBe(404);
  });

  it("needs a signed-in student", async () => {
    const { app, services } = buildTestApp();

    const response = await app.inject({ method: "DELETE", url: "/courses/c1" });

    expect(response.statusCode).toBe(401);
    expect(services.courseDeletion.deleteCourse).not.toHaveBeenCalled();
  });
});
