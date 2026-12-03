import type { FastifyInstance } from "fastify";
import type { CourseMatchService } from "../services/course-match.service.js";

export interface CourseMatchRoutesOptions {
  courseMatchService: CourseMatchService;
}

const MAX_ITEMS = 50;
const MAX_NAME_CHARS = 200;

/** POST /courses/match: given calendar item names, says which of the caller's courses each item belongs to. */
export async function courseMatchRoutes(app: FastifyInstance, opts: CourseMatchRoutesOptions): Promise<void> {
  const { courseMatchService } = opts;

  app.post<{ Body: { itemNames: string[] } }>(
    "/courses/match",
    {
      schema: {
        body: {
          type: "object",
          required: ["itemNames"],
          additionalProperties: false,
          properties: {
            itemNames: {
              type: "array",
              minItems: 1,
              maxItems: MAX_ITEMS,
              items: { type: "string", minLength: 1, maxLength: MAX_NAME_CHARS },
            },
          },
        },
      },
    },
    async (request) => {
      const matches = await courseMatchService.matchItems(request.userId, request.body.itemNames);
      return { matches };
    },
  );
}
