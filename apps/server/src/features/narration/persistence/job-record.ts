import { z } from "@hono/zod-openapi";
import { assemblyTiming } from "../timing/assembly";
import { narrationDialogueSnapshot } from "../fragments/dialogue-contract";
import { narrationId } from "./variant";
import { narrationFragmentId, narrationTakeReference } from "../takes/catalogue";
import { narrationSelection } from "../providers/settings/studio";

export const jobStatus = z.enum([
  "queued",
  "synthesizing",
  "assembling",
  "publishing",
  "completed",
  "stale",
  "cancelled",
  "failed",
  "uncertain",
]);

export const duration = z.number().finite().positive().max(7200);

export const speed = z.number().finite().min(0.75).max(1.5);

export const approvedSpeed = z.number().finite().positive();

export const fit = z.object({
  requiredSpeed: approvedSpeed,
  limit: approvedSpeed,
  targetDuration: duration,
});

export const pauseIssue = z.object({ message: z.string(), canRecognize: z.boolean() });

export const audioPath = z.string().regex(/^[\w.-]+\.wav$/i);

export const storedJob = z.object({
  id: narrationId,
  kind: z.literal("clip").optional(),
  fragment: narrationFragmentId.optional(),
  localOnly: z.boolean().optional(),
  variantId: narrationId,
  status: jobStatus,
  createdAt: z.iso.datetime(),
  selection: narrationSelection,
  plan: narrationSelection.extend({
    hash: z.hash("sha256"),
    maxTextLength: z.number().int().positive().optional(),
    instructionField: z.enum(["instructions", "speech_metadata.style"]).optional(),
    fragments: z.array(
      z.object({
        id: z.hash("sha256"),
        takeKey: z.hash("sha256"),
        selectedTake: narrationTakeReference.optional(),
        text: z.string(),
        synthesisText: z.string(),
        dialogue: narrationDialogueSnapshot.optional(),
        planningText: z.string().optional(),
        spokenText: z.string().optional(),
        pauses: z
          .array(
            z.object({
              duration,
              afterWords: z.number().int(),
              at: z.enum(["start", "end"]).optional(),
            }),
          )
          .optional(),
        pronunciation: z.array(z.object({ word: z.string(), pronunciation: z.string() })),
      }),
    ),
  }),
  requestedDuration: duration.optional(),
  speed: speed.optional(),
  approvedSpeed: approvedSpeed.optional(),
  fit: fit.optional(),
  pauseIssue: pauseIssue.optional(),
  timingIssue: pauseIssue.optional(),
  sourceDigest: z.string(),
  textVersion: z.string(),
  message: z.string().optional(),
  assembled: z
    .object({
      file: audioPath,
      duration: z.number().positive(),
      timing: z.array(assemblyTiming).optional(),
      intervals: z
        .record(
          z.string(),
          z.object({
            start: z.number().nonnegative(),
            end: z.number().nonnegative(),
          }),
        )
        .optional(),
    })
    .optional(),
  publishedFile: z
    .string()
    .regex(/^assets\/narration\/[a-f0-9]{64}\.wav$/)
    .optional(),
});

export type StoredJob = z.infer<typeof storedJob>;

export const inProgress = new Set<StoredJob["status"]>([
  "queued",
  "synthesizing",
  "assembling",
  "publishing",
]);
