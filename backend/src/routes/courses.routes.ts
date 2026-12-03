import type { FastifyInstance } from "fastify";
import type { CourseDeletionService } from "../services/course-deletion.service.js";
import type { CoursesService } from "../services/courses.service.js";
import { toCourseResponse } from "./mappers.js";

export interface CoursesRoutesOptions {
  coursesService: CoursesService;
  courseDeletionService: CourseDeletionService;
}

export async function coursesRoutes(app: FastifyInstance, opts: CoursesRoutesOptions): Promise<void> {
  const { coursesService, courseDeletionService } = opts;

  app.post<{ Body: { name: string } }>(
    "/courses",
    {
      schema: {
        body: {
          type: "object",
          required: ["name"],
          additionalProperties: false,
          properties: { name: { type: "string", minLength: 1 } },
        },
      },
    },
    async (request, reply) => {
      const course = await coursesService.createCourse(request.userId, { name: request.body.name });
      return reply.status(201).send(toCourseResponse(course));
    },
  );

  app.delete<{ Params: { courseId: string } }>("/courses/:courseId", async (request, reply) => {
    await courseDeletionService.deleteCourse(request.userId, request.params.courseId);
    return reply.status(204).send();
  });

  app.get("/courses", async (request) => {
    const courses = await coursesService.listCourses(request.userId);
    return { courses: courses.map(toCourseResponse) };
  });
}
