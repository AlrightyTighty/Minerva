import type { AssignmentsRepository } from "../repositories/assignments.repository.js";
import type { CoursesRepository } from "../repositories/courses.repository.js";
import type { CoursesService } from "./courses.service.js";
import type { FilesService } from "./files.service.js";

export interface CourseDeletionDeps {
  courses: Pick<CoursesService, "getCourse">;
  repository: Pick<CoursesRepository, "softDelete">;
  files: Pick<FilesService, "listFiles" | "deleteFile">;
  assignments: Pick<AssignmentsRepository, "listByCourse" | "softDelete">;
  now: () => Date;
}

/**
 * Deletes a course with what belongs to it. Apart from CoursesService because the files service depends on that one.
 * Threads are left as they are: they can only be listed through their course.
 */
export class CourseDeletionService {
  constructor(private readonly deps: CourseDeletionDeps) {}

  /** Soft deletes. The course goes last, so after a failure part way it is still there to delete again. */
  async deleteCourse(userId: string, courseId: string): Promise<void> {
    const { courses, repository, files, assignments, now } = this.deps;
    await courses.getCourse(userId, courseId);

    // through the files service, which also takes each file out of the search index
    for (const file of await files.listFiles(userId, courseId)) {
      await files.deleteFile(userId, courseId, file.fileId);
    }
    const deletedAt = now().toISOString();
    for (const assignment of await assignments.listByCourse(userId, courseId)) {
      if (!assignment.deletedAt) {
        await assignments.softDelete({ userId, courseId, assignmentId: assignment.assignmentId }, deletedAt);
      }
    }
    await repository.softDelete(userId, courseId, deletedAt);
  }
}
