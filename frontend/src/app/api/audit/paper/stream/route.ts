import type { SSEStageEvent } from "@/lib/types";
import { runPaperAuditServerless } from "@/server/pipeline";

export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    max_hops?: number;
    max_nodes?: number;
  };
  const query = (body.query ?? "").trim();
  const maxHops = Math.min(Math.max(Number(body.max_hops ?? 3), 1), 3);
  const maxNodes = Math.min(Math.max(Number(body.max_nodes ?? 28), 5), 40);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (evt: SSEStageEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
      };

      try {
        if (query.length < 2) {
          send({
            stage: "error",
            step: 1,
            total_steps: 4,
            message: "Invalid query",
            detail: "Query must contain at least 2 characters.",
            audit: null,
          });
          return;
        }
        await runPaperAuditServerless(query, maxHops, maxNodes, send);
      } catch (err: unknown) {
        send({
          stage: "error",
          step: 1,
          total_steps: 4,
          message: "Audit pipeline encountered an error",
          detail: err instanceof Error ? err.message : "Unknown error",
          audit: null,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
