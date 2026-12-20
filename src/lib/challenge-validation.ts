import { z } from "zod";
import { CHECK_IN_ATTACHMENT_MAX_BASE64_LENGTH } from "@/lib/check-in-image";

const isoDate = z.iso.date("Date must be a valid calendar date in YYYY-MM-DD format.");

export const viewerSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullish(),
  role: z.enum(["user", "admin"]),
  telegram: z.object({ id: z.string(), displayName: z.string().nullable() }).nullable().optional(),
});

export const challengeSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  startDate: isoDate,
  durationDays: z.number().int().positive(),
  frequency: z.literal("daily"),
  attachmentRequired: z.boolean(),
  createdBy: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const checkInStatusSchema = z.enum([
  "not_joined",
  "before_start",
  "after_end",
  "available",
  "checked_in",
]);

export const challengeSummarySchema = challengeSchema.extend({
  isJoined: z.boolean(),
  elapsedDays: z.number().int().nonnegative(),
  challengeDate: isoDate,
  checkInStatus: checkInStatusSchema,
  checkedInAt: z.date().nullable(),
});

export const participantPreviewSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .catch(null),
});

export const challengeCardSchema = challengeSummarySchema.extend({
  participants: z.array(participantPreviewSchema).max(3),
});

export const challengeListSchema = z.array(challengeCardSchema);

export const standingsSchema = z.array(
  participantPreviewSchema.extend({
    score: z.number().int().nonnegative(),
    rank: z.number().int().positive(),
  }),
);

export const historyInputSchema = z.object({
  challengeId: z.string().min(1).max(100),
  participantId: z.string().min(1).max(100),
});

export const challengeIdSchema = z
  .object({
    challengeId: z.string("Challenge ID is required.").trim().min(1).max(100),
  })
  .transform(({ challengeId }) => challengeId);

export const createChallengeInputSchema = z.object({
  name: z.string().trim().min(1, "Challenge name is required.").max(80),
  description: z
    .string()
    .trim()
    .max(5000, "Challenge description must be 5,000 characters or fewer.")
    .nullish()
    .transform((description) => description || null),
  startDate: isoDate,
  durationDays: z
    .number("Duration must be a number.")
    .int("Duration must be a whole number of days.")
    .min(1, "Duration must be at least 1 day.")
    .max(365, "Duration must be 365 days or fewer."),
  frequency: z.literal("daily", "Frequency must be daily."),
  attachmentRequired: z.boolean("Attachment required must be true or false."),
});

export const joinChallengeResponseSchema = z.object({
  challengeId: z.string(),
  isJoined: z.literal(true),
});

export const createCheckInInputSchema = z.object({
  challengeId: z.string("Challenge ID is required.").trim().min(1).max(100),
  note: z
    .string()
    .trim()
    .max(1000, "Note must be 1,000 characters or fewer.")
    .nullish()
    .transform((note) => note || null),
  attachment: z
    .base64("The attachment could not be read. Please choose it again.")
    .max(CHECK_IN_ATTACHMENT_MAX_BASE64_LENGTH, "Attachment must be 5 MB or smaller.")
    .nullish()
    .transform((attachment) => attachment || null),
});

export const checkInResponseSchema = z.object({
  id: z.string(),
  challengeId: z.string(),
  challengeDate: isoDate,
  note: z.string().nullable(),
  attachmentKey: z.string().nullable(),
  createdAt: z.date(),
});

export type ChallengeSummary = z.infer<typeof challengeSummarySchema>;
export type ChallengeCardData = z.infer<typeof challengeCardSchema>;
export type ParticipantPreview = z.infer<typeof participantPreviewSchema>;
export type CreateChallengeInput = z.infer<typeof createChallengeInputSchema>;
export type CreateCheckInInput = z.infer<typeof createCheckInInputSchema>;
export type CheckInResponse = z.infer<typeof checkInResponseSchema>;
export type CheckInStatus = z.infer<typeof checkInStatusSchema>;
