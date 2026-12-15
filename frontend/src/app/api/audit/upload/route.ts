import { NextResponse } from "next/server";

import { runBibliographyAuditServerless } from "@/server/pipeline";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { detail: "Missing uploaded file." },
        { status: 400 },
      );
    }

    const filename = file.name || "upload.bib";
    const lower = filename.toLowerCase().trim();
    if (
      !lower.endsWith(".pdf") &&
      !lower.endsWith(".bib") &&
      !lower.endsWith(".bibtex")
    ) {
      return NextResponse.json(
        { detail: "Unsupported file type. Please upload a .pdf or .bib file." },
        { status: 400 },
      );
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { detail: "Uploaded file exceeds the 10 MB size limit." },
        { status: 413 },
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length === 0) {
      return NextResponse.json(
        { detail: "Uploaded file is empty." },
        { status: 400 },
      );
    }

    const audit = await runBibliographyAuditServerless(buf, filename);
    return NextResponse.json(audit);
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Bibliography audit failed.";
    return NextResponse.json({ detail: msg }, { status: 422 });
  }
}
