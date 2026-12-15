import { NextResponse } from "next/server";

import type { SimulationRequest } from "@/lib/types";
import { simulateRetractionServerless } from "@/server/epignn";
import { loadAuditById } from "@/server/store";


export async function POST(req: Request) {
  try {
    const body = (await req.json()) as SimulationRequest;
    let graph = body.graph_payload ?? null;
    let rootNodeId: string | null = null;

    if (!graph && body.audit_id) {
      const saved = loadAuditById(body.audit_id);
      if (!saved) {
        return NextResponse.json(
          {
            detail: `Audit '${body.audit_id}' not found. Pass graph_payload for stateless simulation.`,
          },
          { status: 404 },
        );
      }
      graph = saved.graph;
      rootNodeId = saved.root_node_id;
    }

    if (!graph) {
      return NextResponse.json(
        { detail: "Provide either audit_id or graph_payload to run simulation." },
        { status: 400 },
      );
    }

    const result = simulateRetractionServerless(
      graph,
      body.toggled_retracted_ids ?? [],
      body.audit_id ?? null,
      rootNodeId,
    );
    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Simulation failed.";
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
