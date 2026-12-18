/**
 * Drive one video job: call FastAPI /v1/videos/process (SSE), persist Video
 * row updates as events arrive, and yield those events for Redis publishing.
 */

import { context } from "@opentelemetry/api";
import { mintIngestionAssertion } from "@/lib/auth/assertion";
import type { AppSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { ensureIngestOtel, ingestTracer, injectTraceHeaders } from "@/lib/otel/ingest";
import type { VideoProgressEvent } from "@/lib/video/events";

export async function* runVideoJob(
  session: AppSession,
  videoId: string,
): AsyncGenerator<VideoProgressEvent> {
  ensureIngestOtel();
  const span = ingestTracer().startSpan("video.run", {
    attributes: { "tb.video_id": videoId },
  });
  try {
    yield* runBody(session, videoId);
  } finally {
    span.end();
  }
}

async function* runBody(
  session: AppSession,
  videoId: string,
): AsyncGenerator<VideoProgressEvent> {
  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: { id: true, originalKey: true, originalName: true, status: true, article: { select: { authorId: true } } },
  });
  if (!video || video.article.authorId !== session.userId) {
    yield { type: "failed", data: { videoId, code: "missing", message: "That video was not found." } };
    return;
  }
  if (video.status === "ready") {
    yield { type: "failed", data: { videoId, code: "busy", message: "That video is already processed." } };
    return;
  }

  await prisma.video.update({
    where: { id: videoId },
    data: { status: "processing", errorMessage: null, processingJobId: videoId },
  });

  const assertion = await mintIngestionAssertion(session, new Date());
  if (!assertion) {
    await failVideo(videoId, "Ingestion is not configured. AUTH_ASSERTION_KEYS has to match the Python service.");
    yield { type: "failed", data: { videoId, code: "config", message: "Ingestion is not configured." } };
    return;
  }

  const base = (process.env.INGESTION_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
  let response: Response;
  try {
    const headers = injectTraceHeaders(
      {
        Authorization: `Bearer ${assertion}`,
        Accept: "text/event-stream",
        "Content-Type": "application/json",
      },
      context.active(),
    );
    response = await fetch(`${base}/v1/videos/process`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        videoId,
        sourceKey: video.originalKey,
        originalName: video.originalName,
      }),
      // Long transcode — allow up to 2h for a 1080p movie.
      signal: AbortSignal.timeout(2 * 60 * 60 * 1000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    const message = timedOut
      ? "Transcoding this video took too long."
      : "The ingestion service is not running. Start it from backend/ on port 8080.";
    await failVideo(videoId, message);
    yield { type: "failed", data: { videoId, code: "upstream", message } };
    return;
  }

  if (!response.ok || !response.body) {
    const message =
      response.status === 404
        ? "The ingestion service is missing /v1/videos/process. Restart it from backend/."
        : `The video pipeline rejected the request (${response.status}).`;
    await failVideo(videoId, message);
    yield { type: "failed", data: { videoId, code: "upstream", message } };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let ready = false;
  let failed: { code: string; message: string } | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const event = parseSseChunk(chunk);
      if (!event) continue;
      yield event;
      if (event.type === "ready") {
        ready = true;
        await persistReady(videoId, event.data);
      } else if (event.type === "failed") {
        failed = event.data;
      }
    }
  }

  if (failed) {
    await failVideo(videoId, failed.message);
    return;
  }
  if (!ready) {
    await failVideo(videoId, "The pipeline ended without a 'ready' event.");
    yield { type: "failed", data: { videoId, code: "incomplete", message: "No ready event." } };
  }
}

function parseSseChunk(chunk: string): VideoProgressEvent | null {
  let type: string | null = null;
  const dataLines: string[] = [];
  for (const line of chunk.split("\n")) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (!type || dataLines.length === 0) return null;
  try {
    const data = JSON.parse(dataLines.join("\n"));
    if (type === "progress") return { type: "progress", data };
    if (type === "ready") return { type: "ready", data };
    if (type === "failed") return { type: "failed", data };
    return null;
  } catch {
    return null;
  }
}

async function persistReady(
  videoId: string,
  data: Extract<VideoProgressEvent, { type: "ready" }>["data"],
): Promise<void> {
  await prisma.video.update({
    where: { id: videoId },
    data: {
      status: "ready",
      durationSeconds: Math.round(data.duration),
      width: data.width,
      height: data.height,
      videoCodec: data.videoCodec,
      audioCodec: data.audioCodec,
      masterPlaylistKey: data.masterPlaylistKey,
      downloadMp4Key: data.downloadMp4Key,
      posterKey: data.posterKey,
      captionsKey: data.captionsKey ?? null,
      transcriptKey: data.transcriptKey ?? null,
      chapters: data.chapters ?? [],
      errorMessage: null,
    },
  });
}

async function failVideo(videoId: string, message: string): Promise<void> {
  await prisma.video
    .update({
      where: { id: videoId },
      data: { status: "failed", errorMessage: message.slice(0, 8000) },
    })
    .catch(() => {});
}
