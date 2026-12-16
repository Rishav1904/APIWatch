import { env } from "../../src/config/env.js";
import { createEmbeddingModel } from "../../src/ai/embeddings.js";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { diagnosisOutputSchema, validateAndSanitizeCitations } from "../../src/ai/diagnosisService.js";

describe("Live Google Gemini Embedding & Structured Diagnosis Integration", () => {
  test("generates embeddings and valid citation-grounded JSON using live Gemini API", async () => {
    if (!env.ai.googleApiKey) {
      throw new Error("GOOGLE_API_KEY must be set to execute live AI integration tests.");
    }

    const embed = createEmbeddingModel();
    const vector = await embed.embedQuery("Payment Gateway API HTTP 503 connection pool exhausted");
    expect(Array.isArray(vector)).toBe(true);
    expect(vector.length).toBeGreaterThan(100);

    const llm = new ChatGoogleGenerativeAI({
      apiKey: env.ai.googleApiKey,
      model: env.ai.geminiModel,
      temperature: 0.1,
    });

    const evidenceRegistry = [
      { citationKey: "M1", title: "Payment check", excerpt: "HTTP 503 Service Unavailable after 140ms" },
      { citationKey: "D1", title: "Payment Runbook", excerpt: "Check PgBouncer pool saturation when HTTP 503 occurs." },
    ];

    const res = await llm.invoke(
      `Return ONLY valid JSON matching {"summary":string,"observations":[{"statement":string,"citations":[string]}],"possibleRootCauses":[{"cause":string,"confidence":"low","reasoning":string,"citations":[string]}],"recommendedActions":[{"priority":1,"action":string,"reason":string,"citations":[string]}]}. Cite ONLY from ["M1","D1"]. Evidence: ${JSON.stringify(evidenceRegistry)}`,
    );

    const text = typeof res.content === "string" ? res.content : res.text;
    const match = text.match(/\{[\s\S]*\}/);
    expect(match).toBeTruthy();
    const parsed = diagnosisOutputSchema.parse(JSON.parse(match[0]));
    const check = validateAndSanitizeCitations(parsed, evidenceRegistry, { stripUnsupported: true });
    expect(check.invalidKeys.length).toBe(0);
  }, 30000);
});
