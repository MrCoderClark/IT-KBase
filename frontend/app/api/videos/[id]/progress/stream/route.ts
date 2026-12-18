import { canReadArticle } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { readVideoEvents, type VideoProgressEvent } from "@/lib/video/events";

export const maxDuration = 1800; // long transcodes

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in to continue.", { status: 401 });

  const { id } = await context.params;
  if (!id) return new Response("Missing video id.", { status: 400 });

  const video = await prisma.video.findUnique({
    where: { id },
    select: { id: true, status: true, article: { select: { authorId: true, status: true } } },
  });
  if (!video) return new Response("Video not found.", { status: 404 });
  if (!canReadArticle(session.role, session.userId, video.article)) {
    return new Response("You cannot view this video.", { status: 403 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: VideoProgressEvent) => {
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`));
      };

      // Fast-path: already terminal — emit one event and close so the client refreshes.
      if (video.status === "ready") {
        send({ type: "ready", data: terminalReadyPayload(id) });
        controller.close();
        return;
      }
      if (video.status === "failed") {
        send({
          type: "failed",
          data: { videoId: id, code: "terminal", message: "This transcode already failed." },
        });
        controller.close();
        return;
      }

      try {
        for await (const item of readVideoEvents(id, { signal: request.signal })) {
          send(item);
        }
      } catch (err) {
        send({
          type: "failed",
          data: {
            videoId: id,
            code: "stream",
            message: err instanceof Error ? err.message : "The pipeline stream dropped.",
          },
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

type ReadyData = Extract<VideoProgressEvent, { type: "ready" }>["data"];

/** A minimal 'ready' payload for the terminal fast-path — the client only reads .type. */
function terminalReadyPayload(id: string): ReadyData {
  return {
    videoId: id,
    duration: 0,
    width: 0,
    height: 0,
    videoCodec: "",
    audioCodec: null,
    container: "",
    masterPlaylistKey: "",
    variantKeys: {},
    downloadMp4Key: "",
    posterKey: "",
    captionsKey: null,
    transcriptKey: null,
    chapters: [],
  };
}
