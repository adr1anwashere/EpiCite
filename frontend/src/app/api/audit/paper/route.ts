import { NextResponse } from "next/server";

import { runPaperAuditServerless } from "@/server/pipeline";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      query?: string;
      max_hops?: number;
      max_nodes?: number;
    };
    const query = (body.query ?? "").trim();
    if (query.length < 2) {
      return NextResponse.json(
        { detail: "Query must contain at least 2 characters." },
        { status: 422 },
      );
    }
    const audit = await runPaperAuditServerless(
      query,
      Math.min(Math.max(Number(body.max_hops ?? 3), 1), 3),
      Math.min(Math.max(Number(body.max_nodes ?? 28), 5), 40),
    );
    return NextResponse.json(audit);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Audit failed.";
    const status = msg.includes("Could not resolve") ? 404 : 500;
    return NextResponse.json({ detail: msg }, { status });
  }
}
