import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { maskPii } from "./pii-mask.server";

/**
 * Shared write point for QuestionLog so all questionText and answerText values
 * have emails and phone numbers masked before persistence.
 */
export function createQuestionLog(data: Prisma.QuestionLogUncheckedCreateInput) {
  return prisma.questionLog.create({
    data: {
      ...data,
      questionText: maskPii(data.questionText),
      answerText: maskPii(data.answerText),
    },
  });
}
