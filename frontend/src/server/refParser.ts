/**
 * Zero-native-dependency 3-tier .bib and .pdf reference extractor for Vercel serverless.
 */

import zlib from "node:zlib";

import { normalizeDoi } from "./store";

const DOI_RE = /(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/gi;
const ARXIV_RE = /(?:arxiv(?:\.org\/(?:abs|pdf)\/|:\s*))(\d{4}\.\d{4,5})(?:v\d+)?/gi;
const REF_SECTION_RE =
  /\n\s*(?:\d+\.?\s+)?(?:references|bibliography|works cited|literature cited)\s*\n/gi;

export interface ExtractedRefs {
  fileType: "bib" | "pdf";
  queries: string[];
  extractedCount: number;
}

export function extractBibtexQueries(rawText: string): ExtractedRefs {
  const queries: string[] = [];
  const seen = new Set<string>();

  // Split roughly by @entry blocks
  const entries = rawText.split(/@\w+\s*\{/).slice(1);
  for (const block of entries) {
    const doiMatch = block.match(/\bdoi\s*=\s*[{"]([^}"]+)[}"]/i);
    const eprintMatch = block.match(/\beprint\s*=\s*[{"]([^}"]+)[}"]/i);
    const titleMatch = block.match(/\btitle\s*=\s*[{]([\s\S]*?)[}]\s*,/i) ||
      block.match(/\btitle\s*=\s*"([^"]+)"/i);

    const doi = normalizeDoi(doiMatch?.[1]);
    const arxivId = eprintMatch?.[1]?.match(/(\d{4}\.\d{4,5})/)?.[1] ?? null;
    const title = titleMatch?.[1]?.replace(/[{}]/g, "").replace(/\s+/g, " ").trim() ?? null;

    let q: string | null = null;
    let key: string | null = null;
    if (doi) {
      q = doi;
      key = `doi:${doi}`;
    } else if (arxivId) {
      q = `arXiv:${arxivId}`;
      key = `arxiv:${arxivId}`;
    } else if (title && title.length >= 8) {
      q = title;
      key = `title:${title.toLowerCase()}`;
    }

    if (q && key && !seen.has(key)) {
      seen.add(key);
      queries.push(q);
    }
  }

  // Fallback DOI regex harvest if malformed .bib
  if (queries.length === 0) {
    for (const m of rawText.matchAll(DOI_RE)) {
      const doi = normalizeDoi(m[1]);
      if (doi && !seen.has(`doi:${doi}`)) {
        seen.add(`doi:${doi}`);
        queries.push(doi);
      }
    }
  }

  return { fileType: "bib", queries, extractedCount: queries.length };
}

function extractTextFromPdfBuffer(buf: Buffer): string {
  // Extract text from uncompressed PDF streams AND FlateDecode streams using Node's built-in zlib
  const rawLatin = buf.toString("latin1");
  const chunks: string[] = [rawLatin];

  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of rawLatin.matchAll(streamRe)) {
    const streamStr = match[1];
    if (!streamStr || streamStr.length > 2_000_000) continue;
    const rawStream = Buffer.from(streamStr, "latin1");
    try {
      const inflated = zlib.inflateSync(rawStream).toString("latin1");
      chunks.push(inflated);
    } catch {
      // Not FlateDecode or non-zlib stream; raw text already included above.
    }
  }

  // Pull parenthesized PDF string literals `(text)` from text operators
  const extractedLines: string[] = [];
  for (const chunk of chunks) {
    for (const m of chunk.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|TJ|'|")/g)) {
      const unescaped = m[1]
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, " ")
        .replace(/\\([()\\])/g, "$1");
      extractedLines.push(unescaped);
    }
  }

  const combined = extractedLines.length > 0 ? extractedLines.join("\n") : rawLatin;
  return combined
    .replace(/(10\.\d{4,9}\/)\s*\n\s*([^\s]+)/g, "$1$2")
    .replace(/(10\.\d{4,9}\/[^\s]+-)\s*\n\s*([^\s]+)/g, "$1$2")
    .replace(/([A-Za-z])-\n([a-z])/g, "$1$2");
}

export function extractPdfQueries(buf: Buffer, maxRefs = 25): ExtractedRefs {
  const fullText = extractTextFromPdfBuffer(buf);
  const sectionMatches = Array.from(fullText.matchAll(REF_SECTION_RE));
  const refText =
    sectionMatches.length > 0
      ? fullText.slice(
          (sectionMatches[sectionMatches.length - 1].index ?? 0) +
            sectionMatches[sectionMatches.length - 1][0].length,
        )
      : fullText;

  const queries: string[] = [];
  const seen = new Set<string>();

  for (const m of refText.matchAll(DOI_RE)) {
    const doi = normalizeDoi(m[1]);
    if (doi && !seen.has(`doi:${doi}`)) {
      seen.add(`doi:${doi}`);
      queries.push(doi);
      if (queries.length >= maxRefs) break;
    }
  }

  if (queries.length < maxRefs) {
    for (const m of refText.matchAll(ARXIV_RE)) {
      const aid = m[1];
      if (!seen.has(`arxiv:${aid}`)) {
        seen.add(`arxiv:${aid}`);
        queries.push(`arXiv:${aid}`);
        if (queries.length >= maxRefs) break;
      }
    }
  }

  return { fileType: "pdf", queries, extractedCount: queries.length };
}

export function extractUploadedReferences(
  buf: Buffer,
  filename: string,
): ExtractedRefs {
  const lower = filename.toLowerCase().trim();
  if (lower.endsWith(".bib") || lower.endsWith(".bibtex")) {
    return extractBibtexQueries(buf.toString("utf-8"));
  }
  if (lower.endsWith(".pdf")) {
    return extractPdfQueries(buf);
  }
  throw new Error("Unsupported file type. Please upload a .pdf or .bib file.");
}
