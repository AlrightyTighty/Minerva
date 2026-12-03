import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Course } from "../models/items.js";
import { COURSE_PREFIX, courseSk, userPk } from "../models/keys.js";
import { isConditionalCheckFailed } from "./dynamo-errors.js";
import { queryByPrefix, stripKeys } from "./query-helpers.js";

export class CoursesRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  /** Returns false if a course with that id already exists for the user. */
  async create(course: Course): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: { PK: userPk(course.userId), SK: courseSk(course.courseId), ...course },
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );
      return true;
    } catch (err) {
      if (isConditionalCheckFailed(err)) {
        return false;
      }
      throw err;
    }
  }

  /** Undefined for a course that is missing or soft-deleted. */
  async get(userId: string, courseId: string): Promise<Course | undefined> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: userPk(userId), SK: courseSk(courseId) },
      }),
    );
    if (!result.Item || result.Item.deletedAt) {
      return undefined;
    }
    return stripKeys<Course>(result.Item);
  }

  /** Sets deletedAt. Returns false if the course does not exist. */
  async softDelete(userId: string, courseId: string, deletedAt: string): Promise<boolean> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: userPk(userId), SK: courseSk(courseId) },
          UpdateExpression: "SET deletedAt = :deletedAt",
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeValues: { ":deletedAt": deletedAt },
        }),
      );
      return true;
    } catch (err) {
      if (isConditionalCheckFailed(err)) {
        return false;
      }
      throw err;
    }
  }

  /** The user's courses, without soft-deleted ones. */
  async listByUser(userId: string): Promise<Course[]> {
    const courses = await queryByPrefix<Course>(this.client, this.tableName, userPk(userId), COURSE_PREFIX);
    return courses.filter((course) => !course.deletedAt);
  }
}
