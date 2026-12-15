import { NextResponse } from "next/server";

import { getModelCardData } from "@/server/store";


export async function GET() {
  return NextResponse.json(getModelCardData());
}
