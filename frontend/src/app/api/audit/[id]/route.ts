import { NextResponse } from "next/server";

import { loadAuditById } from "@/server/store";


export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const audit = loadAuditById(decodeURIComponent(id));
  if (!audit) {
    return NextResponse.json(
      { detail: `Audit '${id}' not found.` },
      { status: 404 },
    );
  }
  return NextResponse.json(audit);
}
