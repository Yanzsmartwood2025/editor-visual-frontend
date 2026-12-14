import { z } from "zod";
export const GPU_VIDEO_RECIPE = "wan22-image-to-video";
export const GPU_SPEECH_VIDEO_RECIPE = "wan22-speech-to-video";
export const isGpuVideoRecipe = (recipe: unknown): recipe is typeof GPU_VIDEO_RECIPE | typeof GPU_SPEECH_VIDEO_RECIPE =>
  recipe === GPU_VIDEO_RECIPE || recipe === GPU_SPEECH_VIDEO_RECIPE;
const DEFAULT_NEGATIVE_PROMPT = "blurry, distorted, low quality, text, watermark";
export const gpuVideoOptionsSchema = z
  .object({
    orientation: z.enum(["portrait", "landscape"]).default("portrait"),
    duration: z.union([z.literal(3), z.literal(5)]).default(3),
    steps: z.union([z.literal(30), z.literal(50)]).default(30),
    guidance: z.number().min(1).max(7).default(5),
    seed: z.number().int().min(0).max(2147483647).default(42),
    negativePrompt: z
      .string()
      .max(1000)
      .default(DEFAULT_NEGATIVE_PROMPT),
    fit: z.enum(["contain", "cover"]).default("contain"),
  })
  .strict();
export type GpuVideoOptions = z.infer<typeof gpuVideoOptionsSchema>;
export const gpuVideoRequestSchema = z
  .object({
    projectId: z.string().uuid(),
    threadId: z.string().uuid(),
    mediaId: z.string().uuid(),
    mode: z.enum(["photo", "photo-audio"]).optional().default("photo"),
    audioMediaId: z.string().uuid().optional(),
    prompt: z.string().trim().min(3).max(1500),
    options: gpuVideoOptionsSchema,
    operation: z.enum(["quote", "start", "continue", "preflight", "budget-pilot"]),
    jobId: z.string().uuid().optional(),
    pilotId: z.string().uuid().optional(),
    budgetUsd: z.number().finite().min(0.01).max(1).optional(),
    computeSelectionId: z.string().min(20).max(128).optional(),
  })
  .refine(
    (value) => value.operation !== "continue" || !!value.jobId,
    "Falta la sesión GPU.",
  )
  .refine(
    (value) => !["start", "preflight"].includes(value.operation) || !!value.computeSelectionId,
    "Primero elige una cotización GPU.",
  )
  .refine(
    (value) => value.mode === "photo-audio" ? !!value.audioMediaId && value.audioMediaId !== value.mediaId : !value.audioMediaId,
    "Foto + audio requiere dos archivos diferentes.",
  )
  .refine(
    (value) => value.mode !== "photo-audio" || value.options.negativePrompt === DEFAULT_NEGATIVE_PROMPT,
    "Este modelo usa su indicación negativa original.",
  )
  .refine(
    (value) => value.operation === "budget-pilot"
      ? value.mode === "photo" && value.options.duration === 3 && value.options.steps === 30 &&
        !!value.pilotId && value.budgetUsd !== undefined && !value.computeSelectionId &&
        !value.audioMediaId && !value.jobId
      : !value.pilotId && value.budgetUsd === undefined,
    "La prueba con presupuesto admite solo foto, clip rápido de 3 segundos y un tope aprobado.",
  );
export function validateGpuVideoInput(input: {
  prompt?: string;
  options?: Record<string, unknown>;
  recipe?: string;
}) {
  z.string().trim().min(3).max(1500).parse(input.prompt);
  const options = gpuVideoOptionsSchema.parse(input.options || {});
  if (input.recipe === GPU_SPEECH_VIDEO_RECIPE && options.negativePrompt !== DEFAULT_NEGATIVE_PROMPT) {
    throw new Error("Wan S2V usa la indicación negativa original del modelo.");
  }
  return options;
}
