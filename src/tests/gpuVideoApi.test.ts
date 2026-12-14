import { beforeEach, expect, it, vi } from "vitest";
import handler from "../pages/api/generar/gpu-video";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  scope: vi.fn(),
  media: vi.fn(),
  quote: vi.fn(),
  preflight: vi.fn(),
  start: vi.fn(),
  pilot: vi.fn(),
  saved: vi.fn(),
  status: vi.fn(),
  update: vi.fn(),
  cleanup: vi.fn(),
  admin: vi.fn(),
}));
vi.mock("../lib/firebaseAdmin", () => ({ requireFirebaseUser: mocks.auth }));
vi.mock("../lib/workspaceStore", () => ({
  resolveOwnedWorkspaceScope: mocks.scope,
  getOwnedMediaForUser: mocks.media,
}));
vi.mock("../lib/r2", () => ({
  createR2PresignedGetUrl: ({ key }: { key: string }) => ({
    url: key === "owned-audio" ? "https://r2.example/fresh.mp3" : "https://r2.example/fresh.png",
  }),
}));
vi.mock("../lib/gpu/vastVideoPreflight", () => ({ preflightVastVideoQuote: mocks.preflight }));
vi.mock("../lib/gpu/quote", () => ({ quoteComputeGpuJob: mocks.quote }));
vi.mock("../lib/gpu/orchestrator", () => ({
  startComputeGpuJob: mocks.start,
  startBudgetPilotGpuVideo: mocks.pilot,
  getGpuJobStatusForUser: mocks.status,
  cleanupExpiredComputeJobs: mocks.cleanup,
}));
vi.mock("../lib/gpu/jobStore", () => ({
  getGpuJobForUser: mocks.saved,
  updateGpuJobIfStatus: mocks.update,
  getGpuSupabaseAdmin: mocks.admin,
}));
const projectId = "11111111-1111-4111-8111-111111111111",
  threadId = "22222222-2222-4222-8222-222222222222",
  mediaId = "33333333-3333-4333-8333-333333333333";
const body = {
  projectId,
  threadId,
  mediaId,
  prompt: "Slow camera movement",
  options: {},
  operation: "quote",
};
async function invoke(
  value = body,
  method = "POST",
  query: Record<string, string> = { id: mediaId },
) {
  let code = 0,
    data: any;
  const res: any = {
    setHeader() {},
    status(v: number) {
      code = v;
      return res;
    },
    json(v: any) {
      data = v;
      return res;
    },
  };
  await handler(
    {
      method,
      body: value,
      query,
      headers: { host: "editor.example", "x-forwarded-proto": "https" },
    } as any,
    res,
  );
  return { code, data };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ uid: "owner" });
  mocks.scope.mockResolvedValue({ projectId, threadId });
  mocks.media.mockResolvedValue([{ tipo: "foto", r2_key: "owned-photo" }]);
  mocks.quote.mockResolvedValue({ available: true });
  mocks.start.mockResolvedValue({ id: mediaId, status: "booting" });
});
it("quotes with a renewed owned image without renting", async () => {
  expect((await invoke()).code).toBe(200);
  expect(mocks.media).toHaveBeenCalledWith({
    userId: "owner",
    projectId,
    mediaIds: [mediaId],
  });
  expect(mocks.quote.mock.calls[0][0].inputUrls).toEqual([
    "https://r2.example/fresh.png",
  ]);
  expect(mocks.start).not.toHaveBeenCalled();
});
it("starts only the validated saved-project input and explicit offer", async () => {
  expect(
    (
      await invoke({
        ...body,
        operation: "start",
        computeSelectionId: "a".repeat(43),
      } as any)
    ).code,
  ).toBe(202);
  expect(mocks.start.mock.calls[0][0]).toMatchObject({
    userId: "owner",
    projectId,
    threadId,
    input: {
      recipe: "wan22-image-to-video",
      options: { duration: 3 },
      inputUrls: ["https://r2.example/fresh.png"],
    },
  });
});
it("never rents for missing or foreign photo", async () => {
  mocks.media.mockResolvedValue([]);
  expect((await invoke()).code).toBe(404);
  expect(mocks.start).not.toHaveBeenCalled();
  expect(mocks.quote).not.toHaveBeenCalled();
});
it("rejects unsupported options before even reading media", async () => {
  expect((await invoke({ ...body, options: { duration: 90 } })).code).toBe(400);
  expect(mocks.media).not.toHaveBeenCalled();
});
it("rejects anonymous requests", async () => {
  mocks.auth.mockRejectedValue(new Error());
  expect((await invoke()).code).toBe(401);
  expect(mocks.scope).not.toHaveBeenCalled();
});
it("does not expose another owner or a different recipe during recovery", async () => {
  mocks.saved.mockResolvedValue({
    metadata: { request: { recipe: "ace-step-music" } },
  });
  expect((await invoke(body, "GET")).code).toBe(404);
  expect(mocks.status).not.toHaveBeenCalled();
});
it("cancels an owned running video through the cleanup mechanism", async () => {
  mocks.saved.mockResolvedValue({
    id: mediaId,
    instance_id: 123,
    status: "processing",
    metadata: { request: { recipe: "wan22-image-to-video" } },
  });
  expect((await invoke(body, "DELETE")).code).toBe(200);
  expect(mocks.update.mock.calls[0][2]).toMatchObject({
    status: "cleanup_pending",
    metadata: { cancelRequested: true, terminalStatus: "failed" },
  });
  expect(mocks.cleanup).toHaveBeenCalledOnce();
});

it("recovers only the latest video from the owned project and thread", async () => {
  const chain: any = {};
  for (const name of ["select", "eq", "in", "order"])
    chain[name] = vi.fn(() => chain);
  chain.limit = vi
    .fn()
    .mockResolvedValue({ data: [{ id: mediaId }], error: null });
  mocks.admin.mockReturnValue({ from: vi.fn(() => chain) });
  mocks.saved.mockResolvedValue({
    metadata: { request: { recipe: "wan22-image-to-video" } },
  });
  expect((await invoke(body, "GET", { projectId, threadId })).code).toBe(200);
  expect(chain.eq.mock.calls).toEqual([
    ["user_id", "owner"],
    ["project_id", projectId],
    ["thread_id", threadId],
  ]);
  expect(chain.in).toHaveBeenCalledWith("metadata->request->>recipe", [
    "wan22-image-to-video", "wan22-speech-to-video",
  ]);
  expect(mocks.saved).toHaveBeenCalledWith(mediaId, "owner");
});
it("preserves an output already saved while the GPU is closing", async () => {
  mocks.saved.mockResolvedValue({
    id: mediaId,
    instance_id: 123,
    gallery_item_id: "saved",
    status: "cleanup_pending",
    metadata: { request: { recipe: "wan22-image-to-video" } },
  });
  expect((await invoke(body, "DELETE")).code).toBe(200);
  expect(mocks.update).not.toHaveBeenCalled();
});

const audioMediaId = "44444444-4444-4444-8444-444444444444";
const s2vBody = { ...body, mode: "photo-audio", audioMediaId };
it("quotes S2V with two private project assets in image/audio order, with no allocation", async () => {
  mocks.media.mockResolvedValue([
    { id: audioMediaId, tipo: "audio", r2_key: "owned-audio" },
    { id: mediaId, tipo: "foto", r2_key: "owned-photo" },
  ]);
  expect((await invoke(s2vBody)).code).toBe(200);
  expect(mocks.quote).toHaveBeenCalledWith(expect.objectContaining({
    recipe: "wan22-speech-to-video", ownedVideoInputs: true,
    inputUrls: ["https://r2.example/fresh.png", "https://r2.example/fresh.mp3"],
  }), undefined, { userId: "owner", projectId, threadId });
  expect(mocks.start).not.toHaveBeenCalled();
});
it("rejects missing, remote or non-audio media before S2V quote or rental", async () => {
  expect((await invoke({ ...body, mode: "photo-audio" } as any)).code).toBe(400);
  mocks.media.mockResolvedValue([
    { id: audioMediaId, tipo: "audio", url: "https://foreign.example/track.mp3" },
    { id: mediaId, tipo: "foto", r2_key: "owned-photo" },
  ]);
  expect((await invoke(s2vBody)).code).toBe(404);
  expect(mocks.start).not.toHaveBeenCalled();
  expect(mocks.quote).not.toHaveBeenCalled();
});
it("returns S2V capabilities as disabled without a deployed worker", async () => {
  vi.stubEnv("NAYLA_WAN_S2V_ENABLED", "false");
  try {
    mocks.saved.mockResolvedValue({ metadata: { request: { recipe: "wan22-speech-to-video" } } });
    mocks.status.mockResolvedValue({ recipe: "wan22-speech-to-video" });
    expect((await invoke(body, "GET")).data).toMatchObject({
      capabilities: { photoAudio: false },
      job: { recipe: "wan22-speech-to-video" },
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("preflights an owned quote without calling the allocation or job-store paths", async () => {
  mocks.preflight.mockResolvedValue({ canRent: false, code: "reissued_offer" });
  const result = await invoke({ ...body, operation: "preflight", computeSelectionId: "a".repeat(43) } as any);
  expect(result.code).toBe(200);
  expect(result.data.preflight).toEqual({ canRent: false, code: "reissued_offer" });
  expect(mocks.preflight).toHaveBeenCalledWith(expect.objectContaining({
    recipe: "wan22-image-to-video",
  }), { userId: "owner", projectId, threadId }, "a".repeat(43));
  expect(mocks.start).not.toHaveBeenCalled();
  expect(mocks.status).not.toHaveBeenCalled();
});

it("requires explicit pilot operation and a valid cap before allocation", async () => {
  const args = { ...body, operation: "budget-pilot", pilotId: "5842e1fa-8881-4f52-92fd-f3aa30f3b667" };
  expect((await invoke({ ...args, budgetUsd: 1.1 } as any)).code).toBe(400);
  expect(mocks.pilot).not.toHaveBeenCalled();
  mocks.pilot.mockResolvedValue({ id: mediaId });
  expect((await invoke({ ...args, budgetUsd: 0.45 } as any)).code).toBe(202);
  expect(mocks.pilot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pilotId: args.pilotId, budgetUsd: 0.45 }));
  expect(mocks.start).not.toHaveBeenCalled();
});
