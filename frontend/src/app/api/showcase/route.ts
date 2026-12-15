import { NextResponse } from "next/server";

import { listShowcaseSummaries } from "@/server/store";


export async function GET() {
  return NextResponse.json(listShowcaseSummaries());
}
