import { z } from "@hono/zod-openapi";
import { narrationId } from "../persistence/variant";
import { narrationFragmentId } from "../takes/catalogue";
import {
  jobStatus,
  duration,
  speed,
  approvedSpeed,
  fit,
  pauseIssue,
} from "../persistence/job-record";

const assemblyDecision = z.object({
  allowPauseRecognition: z.boolean().optional(),
  allowTimingRecognition: z.boolean().optional(),
  approvedSpeed: approvedSpeed.optional(),
});

export const narrationJobDecision = assemblyDecision.extend({
  allowUncertain: z.boolean().optional(),
});

export const narrationJobInput = assemblyDecision
  .extend({
    duration: duration.optional(),
    speed: speed.optional(),
    force: z.boolean().optional(),
    fingerprint: z.string().optional(),
  })
  .openapi("NarrationJobInput");

export const narrationPlanOutput = z
  .object({
    characters: z.number().int().nonnegative(),
    totalFragments: z.number().int().nonnegative(),
    readyFragments: z.number().int().nonnegative(),
    newFragments: z.number().int().nonnegative(),
    fingerprint: z.string(),
  })
  .openapi("NarrationPlan");

export const narrationJobOutput = z
  .object({
    id: narrationId,
    kind: z.literal("clip").optional(),
    fragment: narrationFragmentId.optional(),
    status: jobStatus,
    createdAt: z.string(),
    totalFragments: z.number().int().nonnegative(),
    readyFragments: z.number().int().nonnegative(),
    duration: z.number().nonnegative(),
    hasAudio: z.boolean(),
    message: z.string().optional(),
    speed: speed.optional(),
    targetDuration: duration.optional(),
    fit: fit.optional(),
    pauseIssue: pauseIssue.optional(),
    timingIssue: pauseIssue.optional(),
    recognitionProviders: z.array(z.string()).optional(),
    deletionBlocked: z.string().optional(),
    cancelling: z.boolean().optional(),
  })
  .openapi("NarrationJob");

export const narrationJobsOutput = z
  .object({
    jobs: z.array(narrationJobOutput),
    active: narrationId.optional(),
  })
  .openapi("NarrationJobs");

export type NarrationJob = z.infer<typeof narrationJobOutput>;

export type JobInput = z.infer<typeof narrationJobInput>;
export type AssemblyDecision = z.infer<typeof assemblyDecision>;
export type JobDecision = z.infer<typeof narrationJobDecision>;
