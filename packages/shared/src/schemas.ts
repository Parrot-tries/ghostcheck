import { z } from "zod";

export const severitySchema = z.enum(["CRITICAL", "WARNING", "NOTICE", "INFORMATION"]);
export const sourceTypeSchema = z.enum(["local", "zip", "git"]);

export const configPatchSchema = z
  .object({
    disabledRules: z.array(z.string().min(1).max(80)).max(30).optional(),
    severityOverrides: z.record(z.string().min(1).max(80), severitySchema).optional(),
    ignore: z.array(z.string().min(1).max(200)).max(100).optional(),
    maxFiles: z.number().int().min(1).max(50000).optional(),
    maxTotalBytes: z.number().int().min(1024).max(500 * 1024 * 1024).optional(),
    maxFileBytes: z.number().int().min(256).max(10 * 1024 * 1024).optional(),
    maxDurationMs: z.number().int().min(100).max(10 * 60 * 1000).optional(),
    gitHistory: z.boolean().optional(),
  })
  .strict();

export const configFileSchema = configPatchSchema;

export const scanCreateSchema = z
  .object({
    sourceType: z.enum(["local", "git"]),
    location: z.string().trim().min(1).max(2000),
    name: z.string().trim().min(1).max(120).optional(),
    config: configPatchSchema.optional(),
  })
  .strict();

export const reviewActionSchema = z
  .object({
    action: z.enum(["accepted", "rejected", "reset"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const compareQuerySchema = z
  .object({
    base: z.string().min(1).max(80).optional(),
    target: z.string().min(1).max(80).optional(),
  })
  .strict();

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") + ": " : "";
      return path + issue.message;
    })
    .join("; ");
}
