import { addDelta } from "./cvindex";
import { putJson, readBuffer } from "./store";
import { claudeOnce, hasClaudeKey } from "./claude";

// Reads a CV (PDF) with an AI model through Vercel AI Gateway and returns structured, filterable fields.

export const POSITIONS = [
  "Product Manager",
  "Associate Product Manager",
  "Product Owner",
  "Product Designer / UI-UX",
  "Business Analyst",
  "Data Analyst",
  "Software Engineer",
  "QA / Testing",
  "Project Manager",
  "Growth / Digital Marketing",
  "Business Operations",
  "Sales / Key Account",
  "Other",
] as const;

export type CvAnalysis = {
  ts: number;
  model: string;
  name: string;
  email: string;
  phone: string;
  targetPosition: string;
  currentTitle: string;
  currentCompany: string;
  experienceYears: number;
  digitalProduct: boolean;
  digitalProductYears: number;
  bachelor: boolean;
  bsc: boolean;
  degree: string;
  university: string;
  location: string;
  gender: "Male" | "Female" | "Unknown";
  age: number | null;
  ageEstimated: boolean;
  ux: number;
  technical: number;
  business: number;
  productFit: number;
  skills: string[];
  industries: string[];
  summary: string;
  strengths: string;
  gaps: string;
};

const PROMPT = `You are an experienced hiring manager for a digital product team in Bangladesh (telecom VAS, gaming, kids edutainment, AI products).
Read the attached CV and return ONLY a JSON object (no markdown, no commentary) with exactly these keys:

{
 "name": string,
 "email": string,                       // "" if none
 "phone": string,                       // mobile number as written in the CV, "" if none
 "targetPosition": one of ${JSON.stringify(POSITIONS)},  // the role this person is best suited for / applying for, based on the CV title and experience
 "currentTitle": string,                // most recent job title, "" if fresher
 "currentCompany": string,
 "experienceYears": number,             // total professional full-time experience in years, one decimal (internships count as 0.25 each, max 1)
 "digitalProduct": boolean,             // has worked on digital products (apps, web platforms, SaaS, telecom VAS, fintech, e-commerce, games)
 "digitalProductYears": number,
 "bachelor": boolean,                   // has completed (or final semester of) a bachelor degree
 "bsc": boolean,                        // bachelor is a BSc / BEng / BSc-equivalent in science, engineering or CS (false for BBA/BA/BSS)
 "degree": string,                      // highest degree e.g. "BSc in CSE", "BBA in Marketing", "MBA"
 "university": string,
 "location": string,                    // city of residence, e.g. "Dhaka", "Chattogram"; "Unknown" if not stated
 "gender": "Male" | "Female" | "Unknown",   // only if stated or clearly indicated (pronouns, title, common given name); else "Unknown"
 "age": number | null,                  // from date of birth if present; otherwise estimate from SSC/HSC/graduation year (SSC ≈ age 16, bachelor graduation ≈ age 23); null if impossible
 "ageEstimated": boolean,               // true if age was estimated rather than computed from a date of birth
 "ux": integer 0-10,                    // User Journey & UX: user research, journeys, wireframes, usability, Figma, design thinking
 "technical": integer 0-10,             // Technical knowledge: engineering background, APIs, SQL, system design, working with developers, AI/tools
 "business": integer 0-10,              // Business & Analytics: metrics, data analysis, market research, monetisation, P&L, stakeholder management
 "productFit": integer 0-100,           // overall fit for a digital Product Manager / product team role
 "skills": string[],                    // up to 8 key skills/tools
 "industries": string[],                // up to 4 industries worked in, e.g. "Telecom", "Fintech", "E-commerce"
 "summary": string,                     // 1-2 sentences, plain English
 "strengths": string,                   // one short line
 "gaps": string                         // one short line
}
Score strictly and consistently: 0-3 weak, 4-6 moderate, 7-8 strong, 9-10 exceptional. Never invent facts that are not supported by the CV.`;

const num = (v: unknown, lo: number, hi: number, d = 0) => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max = 160) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => str(x, 40)).filter(Boolean).slice(0, n) : []);

function normalise(o: Record<string, unknown>, model: string): CvAnalysis {
  const pos = POSITIONS.find((p) => p.toLowerCase() === String(o.targetPosition || "").toLowerCase()) || "Other";
  const g = String(o.gender || "").toLowerCase();
  const age = o.age === null || o.age === undefined || o.age === "" ? null : Math.round(num(o.age, 15, 75, 0)) || null;
  return {
    ts: Date.now(),
    model,
    name: str(o.name, 80),
    email: str(o.email, 120),
    phone: str(o.phone, 24),
    targetPosition: pos,
    currentTitle: str(o.currentTitle, 100),
    currentCompany: str(o.currentCompany, 100),
    experienceYears: Math.round(num(o.experienceYears, 0, 50) * 10) / 10,
    digitalProduct: o.digitalProduct === true || o.digitalProduct === "true",
    digitalProductYears: Math.round(num(o.digitalProductYears, 0, 50) * 10) / 10,
    bachelor: o.bachelor === true || o.bachelor === "true",
    bsc: o.bsc === true || o.bsc === "true",
    degree: str(o.degree, 100),
    university: str(o.university, 120),
    location: str(o.location, 60) || "Unknown",
    gender: g.startsWith("f") ? "Female" : g.startsWith("m") ? "Male" : "Unknown",
    age,
    ageEstimated: age === null ? false : o.ageEstimated !== false,
    ux: Math.round(num(o.ux, 0, 10)),
    technical: Math.round(num(o.technical, 0, 10)),
    business: Math.round(num(o.business, 0, 10)),
    productFit: Math.round(num(o.productFit, 0, 100)),
    skills: arr(o.skills, 8),
    industries: arr(o.industries, 4),
    summary: str(o.summary, 400),
    strengths: str(o.strengths, 200),
    gaps: str(o.gaps, 200),
  };
}

export function gatewayToken(req?: Request) {
  return req?.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY || "";
}

export async function analysePdf(pdf: Buffer, fileName: string, token: string): Promise<CvAnalysis> {
  if (hasClaudeKey()) {
    const model = process.env.ANTHROPIC_CV_MODEL || "claude-haiku-5-5";
    const text = await claudeOnce(model, [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      },
    ]);
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("Claude did not return JSON");
    return normalise(JSON.parse(m[0]), model);
  }
  if (!token) throw new Error("No AI key is set up yet. Add ANTHROPIC_API_KEY in Vercel.");
  const models = [process.env.CV_AI_MODEL || "anthropic/claude-haiku-5.5", "google/gemini-2.5-flash"];
  let last = "";
  for (const model of models) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 90_000);
      const res = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 1500,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: PROMPT },
                { type: "file", file: { filename: fileName || "cv.pdf", file_data: `data:application/pdf;base64,${pdf.toString("base64")}` } },
              ],
            },
          ],
        }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error?.message || `AI Gateway error ${res.status}`);
      const text: string = j?.choices?.[0]?.message?.content || "";
      const m = text.match(/\{[\s\S]*\}/);
      if (!m) throw new Error("The model did not return JSON");
      return normalise(JSON.parse(m[0]), model);
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(last || "Analysis failed");
}

/** Analyse one stored CV and save the result as cvai/<id>/<ts>.json. */
export async function analyseStoredCv(id: string, fileName: string, token: string): Promise<CvAnalysis> {
  const pdf = await readBuffer(`cvs/${id}.pdf`);
  if (!pdf) throw new Error("PDF not found");
  const a = await analysePdf(pdf, fileName, token);
  await putJson(`cvai/${id}/${a.ts}.json`, a);
  await addDelta({ id, ai: a as unknown as Record<string, unknown> }).catch(() => {});
  return a;
}
