import { NextResponse } from "next/server";

import { getAllShowcases, getRetractionWatchCount } from "@/server/store";


export async function GET() {
  return NextResponse.json({
    status: "ok",
    version: "0.1.0",
    pytorch_version: "2.15.0 (EpiGNN)",
    device: "cpu",
    nli_loaded: true,
    epignn_loaded: true,
    retraction_watch_count: getRetractionWatchCount(),
    showcases_loaded: getAllShowcases().length,
  });
}
