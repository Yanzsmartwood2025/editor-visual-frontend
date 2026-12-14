import { preflightVastVideoQuote } from "../../../lib/gpu/vastVideoPreflight";
import {
  continueVideoSession,
  getVideoSession,
  requestVideoSessionClose,
} from "../../../lib/gpu/videoSession";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { requireFirebaseUser } from "../../../lib/firebaseAdmin";
import {
  getOwnedMediaForUser,
  resolveOwnedWorkspaceScope,
} from "../../../lib/workspaceStore";
import { createR2PresignedGetUrl } from "../../../lib/r2";
import {
  GPU_SPEECH_VIDEO_RECIPE,
  GPU_VIDEO_RECIPE,
  isGpuVideoRecipe,
  gpuVideoRequestSchema,
} from "../../../lib/gpu/videoContract";
import { getGpuRecipePlan } from "../../../lib/gpu/recipes";
import { quoteComputeGpuJob } from "../../../lib/gpu/quote";
import {
  startComputeGpuJob,
  startBudgetPilotGpuVideo,
  getGpuJobStatusForUser,
  cleanupExpiredComputeJobs,
} from "../../../lib/gpu/orchestrator";
import {
  getGpuJobForUser,
  getGpuSupabaseAdmin,
  updateGpuJobIfStatus,
} from "../../../lib/gpu/jobStore";
import { resolveRequestPublicBaseUrl } from "../../../lib/gpu/requestUrl";
import { sanitizeNaylaPublicText } from "../../../lib/naylaSystemCatalog";
export const config = { maxDuration: 120 };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  let user;
  try {
    user = await requireFirebaseUser(req);
  } catch {
    return res
      .status(401)
      .json({ error: "Inicia sesión para usar GPU Video." });
  }
  const capabilities = {
    photoAudio: Boolean(getGpuRecipePlan("video", GPU_SPEECH_VIDEO_RECIPE)?.workerImage),
  };
  try {
    if (req.method === "GET" || req.method === "DELETE") {
      let id: string;
      if (req.method === "GET" && !req.query.id) {
        const scope = await resolveOwnedWorkspaceScope({
          userId: user.uid,
          projectId: z.string().uuid().parse(req.query.projectId),
          threadId: z.string().uuid().parse(req.query.threadId),
        });
        const { data, error } = await getGpuSupabaseAdmin()
          .from("gpu_jobs")
          .select("id")
          .eq("user_id", user.uid)
          .eq("project_id", scope.projectId)
          .eq("thread_id", scope.threadId)
          .in("metadata->request->>recipe", [GPU_VIDEO_RECIPE, GPU_SPEECH_VIDEO_RECIPE])
          .order("created_at", { ascending: false })
          .limit(1);
        if (error) throw error;
        if (!data?.length) return res.status(200).json({ job: null, capabilities });
        id = data[0].id;
      } else id = z.string().uuid().parse(req.query.id);
      const saved = await getGpuJobForUser(id, user.uid);
      if (!saved || !isGpuVideoRecipe(saved.metadata?.request?.recipe))
        return res.status(404).json({ error: "Video no encontrado." });
      if (req.method === "DELETE" && getVideoSession(saved)) {
        if (!saved.instance_id && !saved.destroyed_at)
          return res
            .status(409)
            .json({
              error:
                "La reserva sigue arrancando. Consulta el estado antes de cancelar.",
            });
        await requestVideoSessionClose(saved);
        await cleanupExpiredComputeJobs();
        return res
          .status(200)
          .json({
            job: await getGpuJobStatusForUser({ jobId: id, userId: user.uid }),
          });
      }
      if (
        req.method === "DELETE" &&
        !saved.gallery_item_id &&
        !["completed", "failed", "expired"].includes(saved.status)
      ) {
        if (!saved.instance_id)
          return res.status(409).json({
            error:
              "La reserva sigue arrancando. Consulta el estado antes de cancelar.",
          });
        await updateGpuJobIfStatus(saved.id, saved.status, {
          lease_expires_at: new Date(Date.now() - 1000).toISOString(),
          status: "cleanup_pending",
          metadata: {
            ...saved.metadata,
            cancelRequested: true,
            terminalStatus: "failed",
          },
          error_message: "Cancelado por el usuario.",
        });
        await cleanupExpiredComputeJobs();
      }
      return res.status(200).json({
        capabilities,
        job: await getGpuJobStatusForUser({ jobId: id, userId: user.uid }),
      });
    }
    if (req.method !== "POST")
      return res.status(405).json({ error: "Método no permitido." });
    const input = gpuVideoRequestSchema.parse(req.body);
    const scope = await resolveOwnedWorkspaceScope({
      userId: user.uid,
      projectId: input.projectId,
      threadId: input.threadId,
    });
    const media = await getOwnedMediaForUser({
      userId: user.uid,
      projectId: scope.projectId,
      mediaIds: [input.mediaId, ...(input.audioMediaId ? [input.audioMediaId] : [])],
    });
    const photo = input.audioMediaId
      ? media.find((item) => item.id === input.mediaId)
      : media[0];
    const audio = input.audioMediaId
      ? media.find((item) => item.id === input.audioMediaId)
      : null;
    if (!photo || photo.tipo !== "foto")
      return res
        .status(404)
        .json({ error: "Selecciona una foto del proyecto activo." });
    if (input.mode === "photo-audio" && (!photo.r2_key || !audio?.r2_key || audio.tipo !== "audio")) {
      return res.status(404).json({ error: "Selecciona una foto y un audio MP3 guardados en el proyecto activo." });
    }
    const url = photo.r2_key
      ? createR2PresignedGetUrl({ key: photo.r2_key, expiresIn: 3600 }).url
      : photo.url;
    const inputUrls = [url];
    if (audio?.r2_key) {
      inputUrls.push(createR2PresignedGetUrl({ key: audio.r2_key, expiresIn: 3600 }).url);
    }
    const recipe = input.mode === "photo-audio" ? GPU_SPEECH_VIDEO_RECIPE : GPU_VIDEO_RECIPE;
    const request = {
      workload: "video" as const,
      recipe,
      ownedVideoInputs: true as const,
      prompt: input.prompt,
      inputUrls,
      options: input.options,
      computeSelectionId: input.computeSelectionId,
    };
    if (input.operation === "preflight") {
      const preflight = await preflightVastVideoQuote(request, {
        userId: user.uid, projectId: scope.projectId, threadId: scope.threadId,
      }, input.computeSelectionId!);
      return res.status(200).json({ preflight });
    }
    if (input.operation === "continue") {
      const saved = await getGpuJobForUser(input.jobId!, user.uid);
      if (
        !saved ||
        saved.project_id !== scope.projectId ||
        saved.thread_id !== scope.threadId ||
        saved.metadata?.request?.recipe !== recipe ||
        !getVideoSession(saved)
      )
        return res
          .status(404)
          .json({ error: "Sesión de video no encontrada." });
      await continueVideoSession(saved, {
        prompt: input.prompt,
        inputUrls,
        options: input.options,
      });
      return res
        .status(202)
        .json({
          capabilities,
          job: await getGpuJobStatusForUser({
            jobId: saved.id,
            userId: user.uid,
          }),
        });
    }
    if (input.operation === "quote") {
      return res.status(200).json({
        quote: await quoteComputeGpuJob(request, input.computeSelectionId, { userId: user.uid, projectId: scope.projectId, threadId: scope.threadId }),
      });
    }
    if (input.operation === "budget-pilot") {
      if (!scope.projectId || !scope.threadId) return res.status(404).json({ error: "Abre un proyecto y su chat antes de iniciar la prueba." });
      if (!photo.r2_key) return res.status(404).json({ error: "Guarda una foto propia en el proyecto antes de iniciar la prueba." });
      const job = await startBudgetPilotGpuVideo({
        userId: user.uid, projectId: scope.projectId, threadId: scope.threadId,
        input: request, appBaseUrl: resolveRequestPublicBaseUrl(req),
        pilotId: input.pilotId!, budgetUsd: input.budgetUsd!,
      });
      return res.status(202).json({ job, capabilities });
    }
    const job = await startComputeGpuJob({
      userId: user.uid,
      projectId: scope.projectId,
      threadId: scope.threadId,
      input: request,
      appBaseUrl: resolveRequestPublicBaseUrl(req),
    });
    return res.status(202).json({ job, capabilities });
  } catch (error) {
    if (error instanceof z.ZodError)
      return res
        .status(400)
        .json({ error: "Revisa los archivos, el prompt y las opciones de video." });
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo completar la operación GPU.";
    return res.status(409).json({ error: sanitizeNaylaPublicText(message) });
  }
}
