import { describe, expect, it, vi } from "vitest";
import { CourseDeletionService } from "../../src/services/course-deletion.service.js";
import { CourseNotFoundError } from "../../src/services/courses.service.js";

const NOW = new Date("2026-10-26T12:00:00.000Z");

function build() {
  const courses = { getCourse: vi.fn().mockResolvedValue({ courseId: "c1" }) };
  const repository = { softDelete: vi.fn().mockResolvedValue(true) };
  const files = {
    listFiles: vi.fn().mockResolvedValue([{ fileId: "f1" }, { fileId: "f2" }]),
    deleteFile: vi.fn().mockResolvedValue(undefined),
  };
  const assignments = {
    listByCourse: vi.fn().mockResolvedValue([{ assignmentId: "a1" }, { assignmentId: "a2", deletedAt: "t" }]),
    softDelete: vi.fn().mockResolvedValue(true),
  };
  const service = new CourseDeletionService({ courses, repository, files, assignments, now: () => NOW } as never);
  return { service, courses, repository, files, assignments };
}

describe("CourseDeletionService.deleteCourse", () => {
  it("deletes the course's files, so chat and search stop using them", async () => {
    const { service, files } = build();

    await service.deleteCourse("u1", "c1");

    expect(files.deleteFile.mock.calls).toEqual([
      ["u1", "c1", "f1"],
      ["u1", "c1", "f2"],
    ]);
  });

  it("deletes the course's assignments that are not already deleted, so they leave the calendar", async () => {
    const { service, assignments } = build();

    await service.deleteCourse("u1", "c1");

    expect(assignments.softDelete.mock.calls).toEqual([
      [{ userId: "u1", courseId: "c1", assignmentId: "a1" }, NOW.toISOString()],
    ]);
  });

  it("deletes the course last, so a failure part way can be retried", async () => {
    const { service, repository, files } = build();
    files.deleteFile.mockRejectedValueOnce(new Error("queue down"));

    await expect(service.deleteCourse("u1", "c1")).rejects.toThrow("queue down");
    expect(repository.softDelete).not.toHaveBeenCalled();

    await service.deleteCourse("u1", "c1");
    expect(repository.softDelete).toHaveBeenCalledWith("u1", "c1", NOW.toISOString());
  });

  it("changes nothing for a course that is missing, deleted or someone else's", async () => {
    const { service, courses, repository, files, assignments } = build();
    courses.getCourse.mockRejectedValue(new CourseNotFoundError("c9"));

    await expect(service.deleteCourse("u1", "c9")).rejects.toThrow(CourseNotFoundError);
    expect(files.deleteFile).not.toHaveBeenCalled();
    expect(assignments.softDelete).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
  });
});
