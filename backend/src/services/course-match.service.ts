import type { CourseMatch, CourseMatcher } from "../clients/course-matcher.js";
import type { CoursesService } from "./courses.service.js";

/** Matching needs the AI, which is not available right now. */
export class CourseMatchUnavailableError extends Error {
  constructor() {
    super("Course matching is unavailable right now. Please try again.");
  }
}

export interface CourseMatchServiceDeps {
  courses: Pick<CoursesService, "listCourses">;
  matcher: CourseMatcher;
}

export class CourseMatchService {
  constructor(private readonly deps: CourseMatchServiceDeps) {}

  /**
   * Works out which of the user's courses each calendar item belongs to, one result per item name, in order.
   * The AI only ever sees the user's courses, and an id it returns that is not one of them counts as no match.
   */
  async matchItems(userId: string, itemNames: string[]): Promise<CourseMatch[]> {
    if (itemNames.length === 0) {
      return [];
    }

    const courses = await this.deps.courses.listCourses(userId);
    const distinct = [...new Set(itemNames.map((name) => name.trim()).filter((name) => name !== ""))];

    let answers = new Map<string, string>();
    if (courses.length > 0 && distinct.length > 0) {
      const known = new Set(courses.map((course) => course.courseId));
      let matches: CourseMatch[];
      try {
        matches = await this.deps.matcher.match({
          courses: courses.map(({ courseId, name }) => ({ courseId, name })),
          itemNames: distinct,
        });
      } catch (err) {
        console.error(JSON.stringify({ job: "course-match", error: err instanceof Error ? err.message : String(err) }));
        throw new CourseMatchUnavailableError();
      }
      answers = new Map(
        matches.flatMap((match) =>
          match.courseId !== null && known.has(match.courseId) ? [[match.itemName.trim(), match.courseId] as const] : [],
        ),
      );
    }

    return itemNames.map((itemName) => ({ itemName, courseId: answers.get(itemName.trim()) ?? null }));
  }
}
