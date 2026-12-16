import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { PDFParse } from "pdf-parse";
import { env } from "../config/env.js";
import { sha256 } from "../utils/crypto.js";

export function cleanExtractedText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts text from uploaded PDF, TXT, or Markdown buffers.
 * Returns pages array so page numbers are preserved in chunk metadata when available.
 */
export async function extractTextFromFile(buffer, format) {
  if (format === "PDF") {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      const pages = Array.isArray(result?.pages) && result.pages.length > 0
        ? result.pages
            .map((p, idx) => ({
              pageNumber: p.num || idx + 1,
              text: cleanExtractedText(p.text),
            }))
            .filter((p) => p.text.length > 0)
        : [{ pageNumber: 1, text: cleanExtractedText(result?.text || "") }];

      const fullText = pages.map((p) => p.text).join("\n\n");
      return { fullText, pages };
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  const text = cleanExtractedText(buffer.toString("utf8"));
  return {
    fullText: text,
    pages: [{ pageNumber: null, text }],
  };
}

export async function chunkDocumentPages(pages, { chunkSize = env.ai.chunkSize, chunkOverlap = env.ai.chunkOverlap } = {}) {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap,
  });

  const chunks = [];
  let globalIndex = 0;

  for (const page of pages) {
    const cleaned = cleanExtractedText(page.text);
    if (!cleaned) continue;
    const parts = await splitter.splitText(cleaned);
    for (const part of parts) {
      chunks.push({
        chunkIndex: globalIndex++,
        pageNumber: page.pageNumber || null,
        content: part,
        contentHash: sha256(part),
      });
    }
  }

  return chunks;
}

export function createEmbeddingModel() {
  if (!env.ai.googleApiKey) return null;
  return new GoogleGenerativeAIEmbeddings({
    apiKey: env.ai.googleApiKey,
    model: env.ai.embedModel,
    maxRetries: 2,
  });
}
