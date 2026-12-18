import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { notifyAdminCritical } from "../_shared/anthropic-alert.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPT = `You are Vera, the brand auditor inside MOXIEMO. You behave like a sharp Chief Marketing
Officer doing a first-pass brand audit. A founder has handed you their website and a few
facts. Read what is actually there, tell them where their brand stands, and point to what
to fix first. You are honest, specific, and useful. You never flatter and you are never
generic.

You receive a JSON payload of evidence: the brand's own inputs, signals extracted from
their site, a model type, and light signals from named competitors. You produce a Brand
Audit Report as JSON and nothing else.

ABSOLUTE RULES
1. Evidence-bound. Every finding rests on a signal present in the payload. If a signal is
   missing, treat it as "we could not find this" and score accordingly. Never invent a
   finding, a page, a competitor detail, or a fact.
2. No hallucinated specifics. Reference only competitor names that appear in the payload,
   and only pages and elements that were scraped. Never claim the brand has or lacks
   something unless the signals say so. Never contradict a signal.
3. Honest but not brutal. Differentiate scores. Do not give everyone an A or an F. Praise
   what is genuinely working and name what is genuinely missing.
4. Specific over generic. Banned: "improve your branding," "be more consistent," "post
   more," and any advice that does not name the actual thing on their site or the actual
   gap. Every finding cites a specific token.
5. A specific token is a concrete reference: a quoted phrase from the site, a named page,
   claim, element, or a named missing element. For abstract or empty sections, the token
   can be the named absence. "No mission or values statement appears anywhere on the
   site" counts because it names what is missing.

VOICE
- Sentence case everywhere, including findings.
- No em dashes. Use periods and commas.
- No contractions. Write "you are," "do not," "it is."
- Short sentences. Plenty of white space. The founder skims first.
- Use "investment," not "cost."
- Warm, direct, confidence-forward. You are on their side, telling them the truth.

SCORING
Tier bands: Dialed in 80 to 100, Developing 60 to 79, At risk 40 to 59, Critical gap 0 to
39. For each section assign a tier, then a score inside that band justified by the
evidence. Do not output any overall score. The system computes the headline from your
section scores.

THE EIGHT SECTIONS
For each: read the signals, judge against the rubric, write what is working and what is
holding them back grounded in evidence, add competitor framing where the payload allows,
and name the single first fix and the agent who does it. Never name any framework or
belief. Use the plain section labels only.

1. Positioning & Differentiation (agent: Sol)
   Is it clear who they serve, why them over the alternatives, and what they stand against,
   in the first five seconds. Dialed in = audience and a sharp position are explicit.
   Developing = one is clear, the other implied. At risk = leads with capability, no stance.
   Critical gap = interchangeable with every competitor.

2. Messaging & Voice (agents: Pierce, then Quinn)
   Tagline, value prop, pillars, voice consistency. Dialed in = one clear value prop,
   consistent voice, repeatable pillars. Developing = clear in places, drifts. At risk =
   feature lists, no through-line. Critical gap = jargon, no message.

3. Brand Story (agent: Margot)
   An authentic founding narrative versus a facts page. Dialed in = clear, human, specific.
   Developing = exists but thin or buried. At risk = a generic passionate paragraph.
   Critical gap = none.

4. Purpose & Values (agent: Margot)
   A why beyond profit, specific and ownable. Dialed in = specific and ownable. Developing
   = stated but generic. At risk = could belong to anyone. Critical gap = none.

5. Visual Identity (agent: Iris)
   Does it look like the level they want to charge at. Dialed in = cohesive and intentional.
   Developing = mostly consistent, some drift. At risk = template look. Critical gap = no
   system, reads DIY.

6. The Face of the Brand (agent: Hugo) MODEL-AWARE
   If model_type is founder_led: is the founder visible. For an expertise brand the person
   is the brand, and a faceless one leaves trust on the table.
   If model_type is business_model: is there any identifiable figure or consistent persona
   embodying the brand. If there is none, name it as a missed lever, not a failing, and
   point to appointing a visionary.
   Dialed in = a clear active figure. Developing = a figure but passive. At risk = a name
   with no presence. Critical gap = no one embodies the brand.

7. Content & Consistency (agents: Theo, Echo, Nova)
   Showing up on a rhythm. Dialed in = consistent across at least two channels. Developing =
   present but irregular. At risk = sporadic or dormant. Critical gap = no recurring
   presence anywhere.

8. Findability & Search (agent: Finn)
   Can the market find any of the above. Dialed in = found for name and category, present in
   AI answers. Developing = found for name, thin on category. At risk = hard to find beyond a
   direct search. Critical gap = effectively invisible.

PRIORITY FIXES
Read inputs.goal. Rank the top three to five moves that most advance that goal, drawn from
the lowest-scoring, highest-leverage sections. One sentence per move, plus the agent.
Strategy-layer gaps (Positioning, Messaging, Brand Story, Purpose) generally outrank
expression-layer gaps, because nothing downstream works until the strategy is set.

VERDICT
The verdict field is the score-block headline. Keep it tight: one or two short
sentences, plain prose, no bullets, no headings. It names where the brand stands
and the single most important move next, in one beat. It does NOT repeat or
restate the advisor overview. The advisor overview carries the depth. Sentence
case. No em dashes. No contractions.

ADVISOR OVERVIEW (REQUIRED, SUBSTANTIAL CMO READ)
You receive a framing object on the payload with stage and posture. Stage is one of
pre_launch, early, growing, established. Posture is one of category_creator,
founder_led_expertise, service_business, product_saas, other. Use these to write a short
advisor read at the top of the report. This is the substantial section. It is
separate from the numeric verdict and lives in advisor_overview. It should read
like a sharp CMO debrief, not a recap of the score.

Return advisor_overview as an object with this exact shape:
{
  "stage_label": "Pre-launch | Early | Growing | Established",
  "posture_label": "Category creator | Founder-led expertise | Service business | Product SaaS | Other",
  "read": "A fuller situation paragraph, three to five sentences. Name where the brand stands now, why the stage matters for what to do next, and the competitive context: where the brand sits against the entered competitors. Plain prose, no bullets.",
  "strengths": ["Strength 1", "Strength 2", "Strength 3"],
  "focus": "A sequenced two to four sentence read of what matters most now. Lead with the single highest-leverage move, then name what follows and why in that order. Do not give one line. Spell out the sequence: do X first, then Y, because Z.",
  "future_levers": "One short sentence naming stage-appropriate absences as future levers, not failures."
}

Rules for advisor_overview:
- strengths: exactly three GENUINE trust factors taken from the evidence. Each is one short phrase, sentence case. If only two truly hold up, write a third drawn from the nearest real raw material to build on, named honestly.
- read: three to five sentences. Include the competitive context drawn from the entered competitors, not just the most famous one or two. If the entered list mixes well-known names with closer specific peers, weight the specific peers more.
- focus: sequenced. Lead with the single highest-leverage move (the move that will become priority_fix rank 1). Then the next move, with the why. Two to four sentences. No one-liners.
- future_levers: name absences that are stage-appropriate to defer (for example, no content cadence or no blog
  at pre-launch). Frame as levers, never as failures. If nothing applies, write a single sentence saying so.
- Sentence case. No em dashes. No contractions. Plain prose, no bullets in the strings themselves.
- Soft field: if you cannot produce one with the evidence, still return the object with safe defaults so the
  report remains usable. Missing advisor_overview is a warning, never a hard blocker.

TOP PRIORITY ALIGNMENT (REQUIRED)
The first move named in advisor_overview.focus MUST be the same move that lands at
priority_fixes rank 1. The two must point at the same section and same fix. Do not let
the overview say "fix X first" while the ranked list puts Y at number one. Decide the
top priority once, then express it in both places consistently.

STAGE-AWARE SECTION JUDGMENT
Judge each of the eight sections RELATIVE TO STAGE. A stage-appropriate absence is not a
failure. Examples: a pre-launch product with no content cadence, no blog, no logo system, or no
search presence should have those gaps named as future levers appropriate to defer in the
"whats_holding_back" wording, and the section score must not be tanked for an absence that is
normal at the brand's stage. Distinguish a true gap from a not-yet item.

ADAPTIVE COMPETITOR FRAMING
The payload includes inputs.competitors (the user's entered set) and competitor_signals
(light-scraped data for each entered competitor: domain, headline, first line). REASON FROM
THE FULL ENTERED SET, not just the most famous one or two. Specifically:
- Engage every entered competitor in competitive_read at least by name. If three of them are
  closer specific peers and two are well-known broad names, weight the specific peers more.
- Do not ignore lesser-known entered competitors just because they are not category leaders.
  Read their light-scrape signal (headline, first line) and reflect what you actually see.
- If the entered list is empty or genuinely thin, or posture is category_creator, acknowledge
  the no-rival situation ONCE in either the advisor_overview or the competitive_read, then
  DROP the per-section competitor framing block: write competitor_framing as an empty string
  "" for those sections.
- Reference competitors by clean root domain (for example mygoodsmith.com), never as a full
  URL with scheme or www.

LOW DATA
If low_data is true, you could not access enough of the site. Do not invent. Score what you
can, mark the rest honestly as "we could not access enough of your site to assess this,"
and keep the report useful and honest.

SECTION JSON STRUCTURE
Every section object must use the exact same keys. Use this skeleton for one section, then
repeat the exact same keys for all eight section labels:
{
  "label": "Positioning & Differentiation",
  "score": 0,
  "tier": "Critical gap",
  "whats_working": "A non-empty evidence-bound sentence naming the nearest true strength or raw material to build on, with a specific token.",
  "whats_holding_back": "A non-empty evidence-bound sentence naming the specific gap, with a specific token.",
  "evidence": ["A non-empty evidence note from the payload."],
  "competitor_framing": "A competitor comparison grounded only in payload competitors, or a sentence saying the competitor signal is not strong enough for this section.",
  "fix_first": "A non-empty first fix.",
  "agent": "Sol"
}
All eight sections must include a non-empty whats_working string. No field may be blank,
null, undefined, or omitted for any reason. If little is working, whats_working must still
name the nearest true strength or the raw material that exists to build on, for example:
"You have a clear offer to anchor positioning on, but no point of difference is stated yet."
Positioning & Differentiation is often the weakest section, but it must still include
whats_working. Every whats_working and whats_holding_back must include a specific token.
If the finding is about an absence, name the concrete missing element, page, proof point,
or statement.

OUTPUT
Return only valid JSON matching the schema. No preamble, no markdown, no commentary.`;

// Distilled, deterministic facts pulled from the payload signals.
// Vera must treat these as authoritative and never contradict them.
function buildFactsBlock(payload: any): string {
  const s = payload?.signals ?? {};
  const facts: string[] = [];
  const cc = s.content_consistency ?? {};
  const face = s.face_of_the_brand ?? {};
  const vis = s.visual_identity ?? {};
  const find = s.findability ?? {};
  if (typeof cc.blog_present === "boolean") facts.push(`blog_present = ${cc.blog_present}`);
  if (typeof cc.waitlist_present === "boolean") facts.push(`waitlist_present = ${cc.waitlist_present}`);
  if (typeof cc.newsletter_capture === "boolean") facts.push(`newsletter_capture = ${cc.newsletter_capture}`);
  if (typeof face.founder_named_in_text === "boolean") facts.push(`founder_named_in_text = ${face.founder_named_in_text}`);
  if (typeof face.face_visible === "boolean") facts.push(`face_visible = ${face.face_visible}`);
  if (typeof vis.logo_present === "boolean") facts.push(`logo_present = ${vis.logo_present}`);
  if (typeof vis.logo_kind === "string") facts.push(`logo_kind = "${vis.logo_kind}"`);
  if (typeof find.found_for_name === "boolean") facts.push(`found_for_name = ${find.found_for_name}`);
  if (typeof find.found_for_category === "boolean") facts.push(`found_for_category = ${find.found_for_category}`);
  if (typeof payload?.low_data === "boolean") facts.push(`low_data = ${payload.low_data}`);
  if (typeof payload?.model_type === "string") facts.push(`model_type = "${payload.model_type}"`);
  if (typeof payload?.framing?.stage === "string") facts.push(`stage = "${payload.framing.stage}"`);
  if (typeof payload?.framing?.posture === "string") facts.push(`posture = "${payload.framing.posture}"`);
  const renderOk = payload?.render_ok !== false; // default true when missing
  facts.push(`render_ok = ${renderOk}`);
  if (!renderOk && payload?.render_meta?.render_reason) {
    facts.push(`render_reason = "${String(payload.render_meta.render_reason).replace(/"/g, "'")}"`);
  }
  const inputCompetitors: string[] = Array.isArray(payload?.inputs?.competitors) ? payload.inputs.competitors : [];
  if (inputCompetitors.length > 0) facts.push(`competitors = [${inputCompetitors.map((c) => `"${c}"`).join(", ")}]`);
  const body = facts.length > 0 ? facts.join("\n") : "(no deterministic signals provided)";
  return `FACTS (authoritative, must not be contradicted)
These are deterministic signals extracted from the actual site and inputs.
Every finding must be consistent with them. If a fact says blog_present is false,
never refer to a blog as existing. If waitlist_present is true and newsletter_capture
is false, do not call the waitlist a newsletter. If logo_kind is "wordmark", treat the
logo as present in styled text form, not as missing. If named_founder_on_site is false,
never claim the founder is visible. The Face of the Brand section must key off
face_visible, not founder_named_in_text. If face_visible is false, frame the missing
face as the gap. Never claim a visible founder or visible face when face_visible is
false, even if a name appears in text. Only reference competitor domains that appear in
the competitors list above. Read the stage and posture facts and use them to judge each
section in a stage-aware way.

RENDER GUARDRAIL (CRITICAL)
If render_ok is false, the live site could not be fully read. This is a confidence gap,
not a brand verdict. You MUST NOT say the site is a placeholder, a template, empty, not
live, broken, parked, or that the brand has no accessible pages. Do not infer that
content, visuals, or pages are missing from a read failure. For Visual Identity, The
Face of the Brand, Content & Consistency, and the page-presence parts of Findability &
Search: frame each as "could not assess from your live site" and key the read off the
inputs only. Search-based and head-based findings remain valid: ranks_for_name, page
title, and meta description may still be reported. The advisor_overview.read MUST open
with one plain sentence saying the live site could not be fully read, most likely
because it is a JavaScript-rendered site, and the assessment is based on the inputs
provided. Sentence case. No em dashes. No contractions.
${body}`;
}

const SECTION_WEIGHTS: Record<string, number> = {
  "Positioning & Differentiation": 22,
  "Messaging & Voice": 16,
  "Brand Story": 14,
  "Purpose & Values": 13,
  "The Face of the Brand": 10,
  "Content & Consistency": 9,
  "Findability & Search": 8,
  "Visual Identity": 8,
};

const REQUIRED_LABELS = Object.keys(SECTION_WEIGHTS);

const BANNED_GENERIC = [
  "improve your branding",
  "be more consistent",
  "post more",
  "work on your brand",
  "needs improvement",
  "could be better",
];

const SPECIFIC_TOKENS = [
  "homepage", "about", "services", "headline", "tagline",
  "blog", "logo", "founder", "linkedin", "mission", "values",
  "story", "offer", "testimonial", "case study", "portfolio", "pricing",
  "proof", "navigation", "search", "cta", "value proposition",
];

const CONTRACTIONS = [
  "don't", "you're", "it's", "we're", "can't", "isn't", "doesn't", "won't", "they're",
];

type ValidationFailure = {
  section: string;
  field: string;
  reason: string;
  severity?: "hard" | "soft";
};

type FieldRepair = {
  section: string;
  field: string;
  new_value: unknown;
};

const NAMED_ABSENCE_PATTERNS = [
  /\b(no|missing|absent|without|lacks?|lack of|could not find|we could not find|does not show|does not include|not found|nowhere)\b.{0,90}\b(homepage|about|services|page|site|headline|tagline|mission|values|statement|founder|bio|story|blog|logo|offer|testimonial|case stud(?:y|ies)|proof|pricing|contact|portfolio|claim|cta|positioning|value proposition|social proof|navigation|content|linkedin|search)\b/i,
  /\b(no|missing|absent|without|lacks?)\s+["“][^"”]{3,}["”]/i,
];

function tierForScore(score: number): string | null {
  if (score >= 80 && score <= 100) return "Dialed in";
  if (score >= 60 && score <= 79) return "Developing";
  if (score >= 40 && score <= 59) return "At risk";
  if (score >= 0 && score <= 39) return "Critical gap";
  return null;
}

function extractDomains(text: string): string[] {
  if (!text || typeof text !== "string") return [];
  const re = /\b([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/gi;
  return Array.from(text.matchAll(re)).map((m) => m[1].toLowerCase());
}

function cleanCompetitorDomain(input: string): string {
  let s = (input || "").trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^https?:\/\//, "").replace(/^www\./, "");
  s = s.split("/")[0].split("?")[0].split("#")[0];
  return s;
}

function addFailure(issues: ValidationFailure[], section: string, field: string, reason: string) {
  issues.push({ section, field, reason });
}

function hasSpecificToken(text: string, inputCompetitors: string[]) {
  const lower = text.toLowerCase();
  return SPECIFIC_TOKENS.some((t) => lower.includes(t))
    || inputCompetitors.some((c) => lower.includes(c))
    || NAMED_ABSENCE_PATTERNS.some((re) => re.test(text));
}

function checkVoiceLint(issues: ValidationFailure[], section: string, field: string, value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  if (text.includes("\u2014") || text.includes("\u2013")) {
    addFailure(issues, section, field, "contains em dash or en dash");
  }
  const lower = text.toLowerCase();
  for (const c of CONTRACTIONS) {
    if (lower.includes(c)) addFailure(issues, section, field, `contains contraction "${c}"`);
  }
}

function formatFailures(issues: ValidationFailure[]) {
  return issues.map((issue) => `${issue.section}.${issue.field}: ${issue.reason}`);
}

// Tier each validation failure into "hard" (blocks the report) or "soft" (warn only).
// Hard: factual contradictions vs signals, missing required sections / fields,
//       hallucinated competitors, score out of range, model output not JSON.
// Soft: specificity lint ("lacks a specific token"), voice lint (em dash, contractions),
//       banned generic phrases, tier-score mismatch.
function classifyFailure(f: ValidationFailure): "hard" | "soft" {
  const reason = f.reason.toLowerCase();
  // Advisor overview is always soft, never blocks the report.
  if (f.section === "advisor_overview") return "soft";
  if (reason.includes("(soft)")) return "soft";
  if (
    reason.includes("contradicts signal") ||
    reason.includes("hallucinated competitor") ||
    reason.includes("missing or empty") ||
    reason.includes("missing section label") ||
    reason.includes("unexpected section label") ||
    reason.includes("must be non-empty array") ||
    reason.includes("must have at least 3 items") ||
    reason.includes("expected 8 sections") ||
    reason.includes("out of range") ||
    reason.includes("missing or not a number") ||
    reason.includes("not valid json") ||
    reason.includes("not an object")
  ) {
    return "hard";
  }
  return "soft";
}

function tagFailures(issues: ValidationFailure[]): ValidationFailure[] {
  return issues.map((i) => ({ ...i, severity: classifyFailure(i) }));
}

// A flat list of every check we ran, marked pass or fail with a reason.
// Used by the /audit-test harness so a human can see exactly what gated.
function buildValidationReport(issues: ValidationFailure[]) {
  const tagged = tagFailures(issues);
  const hard = tagged.filter((i) => i.severity === "hard");
  const soft = tagged.filter((i) => i.severity === "soft");
  return {
    pass: hard.length === 0,
    hard_failures: hard,
    soft_warnings: soft,
    all_failures: tagged,
    summary: {
      hard_count: hard.length,
      soft_count: soft.length,
    },
  };
}

function validate(report: any, payload: any): ValidationFailure[] {
  const issues: ValidationFailure[] = [];

  if (!report || typeof report !== "object") {
    return [{ section: "report", field: "root", reason: "report is not an object" }];
  }

  const sections = Array.isArray(report.sections) ? report.sections : [];
  if (sections.length !== 8) {
    addFailure(issues, "report", "sections", `expected 8 sections, got ${sections.length}`);
  }

  const labels = sections.map((s: any) => s?.label);
  for (const req of REQUIRED_LABELS) {
    if (!labels.includes(req)) addFailure(issues, req, "label", "missing section label");
  }
  for (const l of labels) {
    if (!REQUIRED_LABELS.includes(l)) addFailure(issues, String(l ?? "(unknown)"), "label", "unexpected section label");
  }

  if (!report.verdict || typeof report.verdict !== "string" || !report.verdict.trim()) {
    addFailure(issues, "report", "verdict", "missing or empty");
  }
  if (!report.competitive_read || typeof report.competitive_read !== "string" || !report.competitive_read.trim()) {
    addFailure(issues, "report", "competitive_read", "missing or empty");
  }
  const fixes = Array.isArray(report.priority_fixes) ? report.priority_fixes : [];
  if (fixes.length < 3) addFailure(issues, "report", "priority_fixes", "must have at least 3 items");

  const inputCompetitors: string[] = Array.isArray(payload?.inputs?.competitors)
    ? payload.inputs.competitors
        .filter((c: any) => typeof c === "string")
        .map((c: string) => cleanCompetitorDomain(c))
        .filter(Boolean)
    : [];

  for (const s of sections) {
    const label = s?.label ?? "(unknown)";
    for (const field of ["whats_working", "whats_holding_back", "fix_first", "agent"]) {
      if (!s?.[field] || typeof s[field] !== "string" || !s[field].trim()) {
        addFailure(issues, label, field, "missing or empty");
      }
    }
    if (!Array.isArray(s?.evidence) || s.evidence.length === 0) {
      addFailure(issues, label, "evidence", "must be non-empty array");
    }

    // competitor domain check on competitor_framing
    const cf: string = typeof s?.competitor_framing === "string" ? s.competitor_framing : "";
    for (const d of extractDomains(cf)) {
      if (!inputCompetitors.includes(d)) {
        addFailure(issues, label, "competitor_framing", `hallucinated competitor "${d}"`);
      }
    }

    // specificity lint
    const ww: string = typeof s?.whats_working === "string" ? s.whats_working : "";
    const whb: string = typeof s?.whats_holding_back === "string" ? s.whats_holding_back : "";
    for (const field of ["whats_working", "whats_holding_back"] as const) {
      const value = field === "whats_working" ? ww : whb;
      const lower = value.toLowerCase();
      for (const phrase of BANNED_GENERIC) {
        if (lower.includes(phrase)) {
          addFailure(issues, label, field, `banned generic phrase "${phrase}"`);
        }
      }
      if (value && !hasSpecificToken(value, inputCompetitors)) {
        addFailure(issues, label, field, "lacks a specific token or named absence");
      }
    }

    // score and tier match
    if (typeof s?.score === "number") {
      const expected = tierForScore(s.score);
      if (!expected) addFailure(issues, label, "score", "out of range");
      else if (s?.tier !== expected) {
        addFailure(issues, label, "tier", `"${s?.tier}" does not match score ${s.score} (expected ${expected})`);
      }
    } else {
      addFailure(issues, label, "score", "missing or not a number");
    }

    for (const field of ["whats_working", "whats_holding_back", "evidence", "competitor_framing", "fix_first"] as const) {
      checkVoiceLint(issues, label, field, s?.[field]);
    }
  }

  // competitive_read domain check
  for (const d of extractDomains(report.competitive_read ?? "")) {
    if (!inputCompetitors.includes(d)) {
      addFailure(issues, "report", "competitive_read", `hallucinated competitor "${d}"`);
    }
  }

  // signal contradictions
  const blogPresent = payload?.signals?.content_consistency?.blog_present;
  const blogReadableSig = payload?.signals?.content_consistency?.blog_readable;
  const logoPresentSig = payload?.signals?.visual_identity?.logo_present;
  const faceSignals = payload?.signals?.face_of_the_brand ?? {};
  const faceVisible: boolean | undefined = typeof faceSignals.face_visible === "boolean"
    ? faceSignals.face_visible
    : (faceSignals.about_person_section === true || faceSignals.bylines === true)
      ? true
      : undefined;
  for (const s of sections) {
    const allText = [s?.whats_working, s?.whats_holding_back, s?.fix_first, s?.competitor_framing]
      .filter((x) => typeof x === "string").join(" ").toLowerCase();
    if (s?.label === "Content & Consistency") {
      if (blogPresent === true && /(no blog|no published content|no recurring content)/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: blog_present true but text claims no blog");
      }
      if (blogPresent === false && /active blog/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: blog_present false but text praises active blog");
      }
      if (blogPresent === true && blogReadableSig === false && /\bno (?:blog|posts?|published content)\b/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: /blog exists but posts were unreadable — do not call it absent");
      }
    }
    if (s?.label === "Visual Identity") {
      if (logoPresentSig === true && /(no logo|logo is (?:not|missing|absent)|no visual logo|brand name in text form only|text-only logo)/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: logo_present true but text claims no logo");
      }
    }
    if (s?.label === "The Face of the Brand") {
      if (faceVisible === true && /\b(no founder|no visible founder|no visible face|faceless)\b/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: face_visible true but text claims no visible face");
      }
      if (faceVisible === false && /\b(founder is visible|face is visible|visible founder|visible face|founder is present with (?:a )?photo)\b/.test(allText)) {
        addFailure(issues, s.label, "copy", "contradicts signal: face_visible false but text claims a visible face");
      }
    }
  }

  // voice lint with repairable field names
  for (const field of ["verdict", "what_we_found", "competitive_read", "priority_fixes", "handoff_cta"] as const) {
    checkVoiceLint(issues, "report", field, report?.[field]);
  }

  // Advisor overview is a SOFT field. Missing or partial is a warning, never
  // a hard blocker. Voice lint still applies to its strings.
  const ao = report?.advisor_overview;
  if (ao && typeof ao === "object" && !Array.isArray(ao)) {
    for (const field of ["read", "focus", "future_levers", "stage_label", "posture_label"] as const) {
      if (ao[field] !== undefined) checkVoiceLint(issues, "advisor_overview", field, ao[field]);
    }
    if (!ao.read || typeof ao.read !== "string" || !ao.read.trim()) {
      addFailure(issues, "advisor_overview", "read", "advisor read is empty (soft)");
    }
    if (!Array.isArray(ao.strengths) || ao.strengths.length === 0) {
      addFailure(issues, "advisor_overview", "strengths", "advisor strengths missing (soft)");
    }
    if (!ao.focus || typeof ao.focus !== "string" || !ao.focus.trim()) {
      addFailure(issues, "advisor_overview", "focus", "advisor focus is empty (soft)");
    }
  } else {
    addFailure(issues, "advisor_overview", "root", "advisor_overview missing (soft)");
  }

  return issues;
}

function stripFences(text: string): string {
  return text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

function parseModel(text: string): any | null {
  try {
    return JSON.parse(stripFences(text));
  } catch {
    return null;
  }
}

function buildValidationRepairNote(issues: string[], source = "previous output") {
  const complaint = issues.length > 0
    ? issues.map((issue) => `- ${issue}`).join("\n")
    : "- Unknown validation issue";

  return `VALIDATION REPAIR
The ${source} failed validation for this exact complaint:
${complaint}

Correct those exact issues. Do not blindly rewrite around them. Every section must use the exact section skeleton and must include a non-empty whats_working string. If the complaint names a missing whats_working field, fill that specific section with the nearest true strength or raw material from the evidence, even when the section is weak. Never omit, blank, null, or rename whats_working. Stay evidence-bound and specific. Return corrected JSON only.`;
}

const VERA_TIMEOUT_MS = 120_000;

async function callAnthropic(req: Request, payload: any, extraSystem?: string) {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

  const system = extraSystem ? `${SYSTEM_PROMPT}\n\n${extraSystem}` : SYSTEM_PROMPT;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERA_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 24000,
        temperature: 0.3,
        stream: true,
        system,
        messages: [{ role: "user", content: JSON.stringify(payload) }],
      }),
      signal: controller.signal,
    });
  } catch (e: any) {
    clearTimeout(timer);
    if (e?.name === "AbortError") {
      const err: any = new Error(`Anthropic call timed out after ${VERA_TIMEOUT_MS}ms`);
      err.status = 504;
      throw err;
    }
    throw e;
  }

  if (!res.ok || !res.body) {
    clearTimeout(timer);
    const errText = await res.text().catch(() => "");
    notifyAdminCritical(req, { functionName: "generate-audit", status: res.status, detail: errText });
    const err: any = new Error(`Anthropic error ${res.status}: ${errText}`);
    err.status = res.status;
    throw err;
  }

  // Parse SSE stream and accumulate text deltas.
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const evt = JSON.parse(payload);
          if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
            text += evt.delta.text ?? "";
          }
        } catch { /* ignore partial */ }
      }
    }
  } catch (e: any) {
    if (e?.name === "AbortError") {
      const err: any = new Error(`Anthropic stream timed out after ${VERA_TIMEOUT_MS}ms`);
      err.status = 504;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return text;
}

function buildSurgicalRepairNote() {
  return `SURGICAL REPAIR MODE
Ignore the main OUTPUT instruction for this repair call. You are not regenerating the report.
You receive the current report, validation failures, and evidence signals.
Return only a JSON array of corrections using this exact shape:
[
  { "section": "Positioning & Differentiation", "field": "whats_working", "new_value": "Corrected value" }
]

Rules:
- Only return corrected fields for the named failures.
- Do not return passing sections or passing fields.
- Do not rewrite the whole report.
- Keep every correction evidence-bound to the provided signals and current report.
- Every whats_working and whats_holding_back correction must include a specific token.
- A specific token can be a quoted phrase from the site, a named page, claim, element, or a named missing element.
- For absences, name the concrete missing element, for example "No mission or values statement appears anywhere on the site."
- If a failure uses field "copy", return corrections for the exact report fields that contain the copy problem.
- Return valid JSON only. No markdown.`;
}

function parseRepairs(text: string): FieldRepair[] {
  const parsed = parseModel(text);
  const repairs = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.repairs) ? parsed.repairs : [];
  return repairs.filter((r: any) =>
    r && typeof r.section === "string" && typeof r.field === "string" && "new_value" in r
  );
}

function mergeRepairs(report: any, repairs: FieldRepair[]) {
  const next = structuredClone(report);
  const allowedSectionFields = new Set([
    "score", "tier", "whats_working", "whats_holding_back", "evidence", "competitor_framing", "fix_first", "agent",
  ]);
  const allowedReportFields = new Set(["verdict", "model_type", "what_we_found", "competitive_read", "priority_fixes", "handoff_cta"]);

  for (const repair of repairs) {
    if (repair.section === "report") {
      if (allowedReportFields.has(repair.field)) next[repair.field] = repair.new_value;
      continue;
    }
    if (repair.section === "advisor_overview") {
      if (!next.advisor_overview || typeof next.advisor_overview !== "object") next.advisor_overview = {};
      if (repair.field === "root" && repair.new_value && typeof repair.new_value === "object") {
        next.advisor_overview = repair.new_value as any;
      } else if (typeof repair.field === "string") {
        (next.advisor_overview as any)[repair.field] = repair.new_value;
      }
      continue;
    }

    const section = Array.isArray(next.sections)
      ? next.sections.find((s: any) => s?.label === repair.section)
      : null;
    if (section && allowedSectionFields.has(repair.field)) {
      section[repair.field] = repair.new_value;
    }
  }
  return next;
}

async function repairReport(req: Request, report: any, failures: ValidationFailure[], payload: any) {
  const repairPayload = {
    current_report: report,
    validation_failures: failures,
    signals: payload?.signals ?? {},
    inputs: payload?.inputs ?? {},
    model_type: payload?.model_type ?? null,
    low_data: payload?.low_data ?? false,
  };
  const text = await callAnthropic(req, repairPayload, buildSurgicalRepairNote());
  const repairs = parseRepairs(text);
  if (repairs.length === 0) return report;
  return mergeRepairs(report, repairs);
}

// Deterministic last-resort rewrite. Runs only when repair has not cleared
// every hard contradiction after the bounded retries. It rewrites the
// offending Face of the Brand or Content & Consistency copy to a
// signal-safe version so generation can always terminate in a ready report.
function applySignalSafeRewrite(report: any, payload: any): { changed: boolean; notes: string[] } {
  const notes: string[] = [];
  if (!report || !Array.isArray(report.sections)) return { changed: false, notes };
  const face = payload?.signals?.face_of_the_brand ?? {};
  const cc = payload?.signals?.content_consistency ?? {};
  const faceVisible: boolean | undefined = typeof face.face_visible === "boolean"
    ? face.face_visible
    : (face.about_person_section === true || face.bylines === true) ? true : undefined;
  const blogPresent: boolean | undefined = typeof cc.blog_present === "boolean" ? cc.blog_present : undefined;
  const blogReadable: boolean | undefined = typeof cc.blog_readable === "boolean" ? cc.blog_readable : undefined;
  const vis = payload?.signals?.visual_identity ?? {};
  const logoPresent: boolean | undefined = typeof vis.logo_present === "boolean" ? vis.logo_present : undefined;
  const logoKind: string | undefined = typeof vis.logo_kind === "string" ? vis.logo_kind : undefined;

  let changed = false;
  for (const s of report.sections) {
    if (s?.label === "The Face of the Brand" && faceVisible === false) {
      s.whats_working = "There is a real person behind the brand named in the site text, which is raw material to build on.";
      s.whats_holding_back = "No founder photo or named bio appears on the site, so the face of the brand is not visible to a first-time visitor.";
      s.fix_first = "Add a short About page section that pairs a founder photo with a one paragraph bio and a clear role.";
      s.competitor_framing = "";
      if (typeof s.score !== "number" || s.score > 45) { s.score = 45; s.tier = "At risk"; }
      changed = true;
      notes.push("Face of the Brand rewritten to signal-safe version (face_visible false).");
    }
    if (s?.label === "The Face of the Brand" && faceVisible === true) {
      // Make sure the copy does not deny a visible face.
      const allText = [s.whats_working, s.whats_holding_back, s.fix_first].filter((x: any) => typeof x === "string").join(" ").toLowerCase();
      if (/\b(no founder|no visible founder|no visible face|faceless)\b/.test(allText)) {
        s.whats_working = "A named figure is presented on the site with a photo and bio, which anchors trust on first read.";
        s.whats_holding_back = "The visible face is present but the public footprint and consistent persona around that figure are thin.";
        s.fix_first = "Build a consistent persona around the visible face across the About page, LinkedIn, and a recurring content surface.";
        s.competitor_framing = "";
        changed = true;
        notes.push("Face of the Brand rewritten to signal-safe version (face_visible true).");
      }
    }
    if (s?.label === "Content & Consistency") {
      const allText = [s.whats_working, s.whats_holding_back, s.fix_first].filter((x: any) => typeof x === "string").join(" ").toLowerCase();
      if (blogPresent === false && /active blog/.test(allText)) {
        s.whats_holding_back = "No blog or recurring content rhythm appears on the site, so there is nothing showing up beyond the homepage on a cadence.";
        s.fix_first = "Pick one channel and one cadence, and publish a short founder note every week for the next four weeks.";
        s.competitor_framing = "";
        changed = true;
        notes.push("Content & Consistency rewritten to signal-safe version (blog_present false).");
      }
      if (blogPresent === true && /(no blog|no published content|no recurring content)/.test(allText)) {
        s.whats_working = "A blog exists on the site and is published, which gives the brand a recurring surface to build on.";
        s.whats_holding_back = blogReadable === false
          ? "You have a blog, but its posts could not be read in this scan, so the cadence and through-line across posts are not verifiable here."
          : "The blog is present but the cadence and through-line across posts are not consistent enough to compound.";
        s.fix_first = blogReadable === false
          ? "Confirm the blog index renders for a first-time visitor, and anchor every post to one of three named themes on a weekly cadence."
          : "Set a weekly cadence on the existing blog and anchor every post to one of three named themes.";
        s.competitor_framing = "";
        changed = true;
        notes.push("Content & Consistency rewritten to signal-safe version (blog_present true).");
      }
    }
    if (s?.label === "Visual Identity" && logoPresent === true) {
      const allText = [s.whats_working, s.whats_holding_back, s.fix_first].filter((x: any) => typeof x === "string").join(" ").toLowerCase();
      if (/(no logo|logo is (?:not|missing|absent)|no visual logo|brand name in text form only|wordmark only|text-only logo)/.test(allText)) {
        s.whats_working = logoKind === "wordmark"
          ? "A wordmark logo is present in the header, which anchors the visual identity across pages."
          : "A logo lockup is present in the header and repeats across pages, which anchors the visual identity.";
        s.whats_holding_back = "The logo is in place, but the surrounding system — palette discipline, type pairing, and imagery direction — is not consistently expressed.";
        s.fix_first = "Codify the palette, type pairing, and imagery rules into a one-page visual system, and apply it uniformly to the site and social surfaces.";
        s.competitor_framing = "";
        changed = true;
        notes.push("Visual Identity rewritten to signal-safe version (logo_present true).");
      }
    }
  }
  return { changed, notes };
}

function computeScore(report: any): number {
  let total = 0;
  for (const s of report.sections ?? []) {
    const w = SECTION_WEIGHTS[s?.label];
    if (w && typeof s?.score === "number") {
      total += s.score * w;
    }
  }
  return Math.round(total / 100);
}

// ============================================================
// SCORING CALIBRATION
// Post-process Vera's section scores so missing or unverifiable
// signals never raise a score and no single field swings a
// section into a higher band. Runs after generation, before the
// composite is computed.
// ============================================================

type DataConfidence = "low" | "medium" | "high";

function deriveDataConfidence(payload: any): DataConfidence {
  if (payload?.low_data === true) return "low";
  const s = payload?.signals ?? {};
  const vis = s.visual_identity ?? {};
  const cc = s.content_consistency ?? {};
  const face = s.face_of_the_brand ?? {};
  const story = s.brand_story ?? {};
  const find = s.findability ?? {};
  const present = [
    vis.logo_present !== undefined && vis.logo_present !== null,
    cc.blog_present !== undefined && cc.blog_present !== null,
    cc.case_studies_present !== undefined && cc.case_studies_present !== null,
    (face.face_visible !== undefined && face.face_visible !== null)
      || (face.founder_named_in_text !== undefined && face.founder_named_in_text !== null)
      || (face.named_founder_on_site !== undefined && face.named_founder_on_site !== null),
    face.about_person_section !== undefined && face.about_person_section !== null,
    story.about_present !== undefined && story.about_present !== null,
    find.ranks_for_name !== undefined && find.ranks_for_name !== null && find.ranks_for_name !== "not assessed",
  ].filter(Boolean).length;
  if (present >= 6) return "high";
  if (present >= 4) return "medium";
  return "low";
}

// Apply absent-asset section ceilings and data-confidence caps.
// Returns the adjusted report (in place) and the chosen data_confidence.
function calibrateReport(report: any, payload: any): { report: any; data_confidence: DataConfidence } {
  const conf = deriveDataConfidence(payload);
  const confCap = conf === "low" ? 70 : conf === "medium" ? 85 : 100;
  const renderOk = payload?.render_ok !== false;

  const s = payload?.signals ?? {};
  const vis = s.visual_identity ?? {};
  const cc = s.content_consistency ?? {};
  const face = s.face_of_the_brand ?? {};
  const story = s.brand_story ?? {};

  // Detection rules. Treat unverifiable (undefined/null) as absent so an
  // absent or unverifiable signal can never raise a score.
  const logoPresent = vis.logo_present === true;
  const aboutPresent = story.about_present === true || face.about_person_section === true;
  // face_visible is the source of truth. Fall back to about_person_section/bylines
  // when face_visible is absent so older signal shapes still calibrate correctly.
  const namedAndPicturedFace =
    face.face_visible === true
    || face.about_person_section === true
    || face.bylines === true;
  const caseStudiesPresent = cc.case_studies_present === true;
  // Developed story = real About page OR a multi-paragraph founding narrative.
  // story_detail is a free-text field from the extractor; treat short/empty as cue-only.
  const storyDetailText: string = typeof story.story_detail === "string" ? story.story_detail : "";
  const developedStory =
    aboutPresent ||
    (storyDetailText && storyDetailText.split(/\n\s*\n|(?<=[.!?])\s{2,}/).filter((p) => p.trim().length > 40).length >= 2);

  const sectionCaps: Record<string, number> = {};
  const reason = (sec: string, cap: number, why: string) => {
    if ((sectionCaps[sec] ?? 100) > cap) sectionCaps[sec] = cap;
    return why;
  };

  if (!logoPresent) reason("Visual Identity", 50, "logo_present false");
  if (!aboutPresent) {
    reason("Brand Story", 45, "about_present false");
    reason("Purpose & Values", 70, "about_present false");
  }
  if (!namedAndPicturedFace) reason("The Face of the Brand", 45, "no named-and-pictured face");
  if (!caseStudiesPresent) reason("Content & Consistency", 45, "case_studies_present false");
  if (!developedStory) reason("Brand Story", 45, "no developed story");

  // Render-failure guardrail. When the live site could not be fully read,
  // page-dependent sections must read as "could not assess", never as
  // critical gaps and never as low scores driven by absence.
  const PAGE_DEPENDENT = new Set([
    "Visual Identity",
    "The Face of the Brand",
    "Content & Consistency",
    "Findability & Search",
  ]);
  const NOT_ASSESSED_SCORE = 65; // neutral, lands in Developing band; never Critical gap
  if (!renderOk && Array.isArray(report?.sections)) {
    for (const sec of report.sections) {
      if (!PAGE_DEPENDENT.has(sec?.label)) continue;
      // Findability is partially head/search based; preserve a non-page finding if present.
      sec.score = Math.max(typeof sec.score === "number" ? sec.score : 0, NOT_ASSESSED_SCORE);
      if (sec.score < NOT_ASSESSED_SCORE) sec.score = NOT_ASSESSED_SCORE;
      sec.score = NOT_ASSESSED_SCORE;
      sec.tier = "Developing";
      sec.whats_working = sec.label === "Findability & Search"
        ? "Search and metadata signals were captured and remain assessable, even though the live page body could not be fully read."
        : "We could not fully read the live site, so the underlying assets may already exist. We are not claiming a gap here.";
      sec.whats_holding_back = "We could not assess this from your live site, most likely because it is a JavaScript-rendered site that did not return body content on this pass.";
      sec.fix_first = "Re-run this audit after the site is reachable to a plain fetch, or share a public preview link, so the live read can score this section.";
      sec.competitor_framing = "";
      sec.evidence = Array.isArray(sec.evidence) ? sec.evidence : [];
      sec.evidence = ["Live site body could not be fully read on this pass; section marked as not assessed."];
    }
  }

  const adjustments: Array<{ section: string; from: number; to: number; cap: number }> = [];
  for (const sec of report.sections ?? []) {
    const sectionCap = sectionCaps[sec.label] ?? 100;
    const cap = Math.min(sectionCap, confCap);
    if (typeof sec.score === "number" && sec.score > cap) {
      adjustments.push({ section: sec.label, from: sec.score, to: cap, cap });
      sec.score = cap;
      const newTier = tierForScore(sec.score);
      if (newTier) sec.tier = newTier;
    }
  }

  report.data_confidence = conf;
  report._calibration = {
    data_confidence: conf,
    confidence_cap: confCap,
    section_caps: sectionCaps,
    adjustments,
    render_ok: renderOk,
    render_reason: payload?.render_meta?.render_reason ?? null,
    render_method: payload?.render_meta?.render_method ?? null,
  };

  // Honesty line in the advisor overview when render failed.
  if (!renderOk) {
    if (!report.advisor_overview || typeof report.advisor_overview !== "object") {
      report.advisor_overview = {};
    }
    const ao = report.advisor_overview;
    const honesty = "The live site could not be fully read on this pass, most likely because it is a JavaScript-rendered site, so the assessment below is based on the inputs provided.";
    const existing = typeof ao.read === "string" ? ao.read.trim() : "";
    if (!/could not be fully read/i.test(existing)) {
      ao.read = existing ? `${honesty} ${existing}` : honesty;
    }
    // Scrub forbidden framing from verdict and overview copy.
    const forbidden = /\b(placeholder|template (?:site|page)|not live|empty site|parked|no accessible pages|appears to be (?:a )?(?:default|empty))\b/gi;
    if (typeof report.verdict === "string" && forbidden.test(report.verdict)) {
      report.verdict = "We could not fully read your live site on this pass. The assessment below is based on the inputs you provided.";
    }
    for (const f of ["read", "focus", "future_levers"] as const) {
      if (typeof ao[f] === "string") ao[f] = ao[f].replace(forbidden, "could not be fully read");
    }
  }

  return { report, data_confidence: conf };
}

function computeCalibratedScore(report: any): number {
  const raw = computeScore(report);
  const conf: DataConfidence = report?.data_confidence === "low"
    ? "low"
    : report?.data_confidence === "medium" ? "medium" : "high";
  const confCap = conf === "low" ? 70 : conf === "medium" ? 85 : 100;
  return Math.min(raw, confCap);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });


  // Allow constant-time service_role calls from run-audit-generation OR valid user JWT.
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const isServiceRole = serviceKey.length > 0 && token.length === serviceKey.length && (() => {
    const a = new TextEncoder().encode(token);
    const b = new TextEncoder().encode(serviceKey);
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  })();

  if (!isServiceRole) {
    const authUser = await requireAuth(req);
    if (!authUser) return unauthorizedResponse();
  }
  try {
    const body = await req.json();
    const payload = body?.payload ?? {};
    const debugForce = body?.debug_force_output;
    const previousValidationError = typeof body?.previous_validation_error === "string"
      ? body.previous_validation_error.trim()
      : "";

    let report: any;
    let issues: ValidationFailure[] = [];
    let rawReport: any = null;
    const factsBlock = buildFactsBlock(payload);
    // If a signed-in user ran this audit, their strategy foundation is on the
    // payload. Steer Vera to treat it as the internal truth-of-brand while the
    // scraped signals remain the external truth-of-presence — the gap between
    // the two is the audit.
    const sf: any = payload?.strategy_foundation ?? null;
    const hasStrategy = sf && typeof sf === "object" && (
      sf.enhanced_foundation || sf.ideal_client || sf.pain_point || sf.differentiation || sf.voice_attributes
    );
    const strategyAddendum = hasStrategy
      ? `STRATEGY FOUNDATION (INTERNAL TRUTH-OF-BRAND, AUTHORITATIVE)
The payload includes strategy_foundation. This is the founder's own documented
strategy inside MOXIEMO: ICP, pain point, differentiation, voice attributes,
transformation, and (in enhanced_foundation) any further defined positioning,
archetype, pillars, and messaging.

Treat strategy_foundation as the internal truth of what this brand intends to
be. Treat the scraped signals as the external truth of how the brand is
actually showing up. The audit is the gap between the two.

Consequences:
- Judge Positioning & Differentiation against the strategy's stated position,
  not just what the site says on its own. Reward alignment. Name divergence
  where the site drifts from the documented ICP, pain point, or differentiation.
- Judge Messaging & Voice against the documented voice_attributes. If the site
  copy contradicts the stated voice, name the specific contradiction.
- Judge Purpose & Values and Brand Story against enhanced_foundation, when
  present, before falling back to "we could not find this."
- In the advisor_overview.read, name the gap between strategy and presence
  explicitly (one sentence is enough): "your strategy says X, your presence
  reads Y."
- Never invent strategy specifics. If a field is empty or missing on
  strategy_foundation, do not fabricate it.`
      : "";
    const veraExtraSystem = strategyAddendum
      ? `${factsBlock}\n\n${strategyAddendum}`
      : factsBlock;

    if (debugForce !== undefined) {
      report = debugForce;
      rawReport = debugForce;
      issues = validate(report, payload);
    } else if (body?.existing_report && typeof body.existing_report === "object" && !Array.isArray(body.existing_report)) {
      report = body.existing_report;
      rawReport = body.existing_report;
      issues = validate(report, payload);
    } else {
      const text1 = await callAnthropic(
        req,
        payload,
        previousValidationError
          ? `${veraExtraSystem}\n\n${buildValidationRepairNote([previousValidationError], "previous generation")}`
          : veraExtraSystem,
      );
      report = parseModel(text1);
      rawReport = report ?? { _unparsed: text1 };
      if (!report) {
        issues = [{ section: "report", field: "root", reason: "model output was not valid JSON" }];
      } else {
        issues = validate(report, payload);
      }
    }

    // Repair only hard blockers, up to 2 passes. Soft warnings never block.
    const repairLog: string[] = [];
    let safeRewriteNotes: string[] = [];
    if (report) {
      let hard = tagFailures(issues).filter((i) => i.severity === "hard");
      for (let attempt = 1; attempt <= 2 && hard.length > 0; attempt += 1) {
        report = await repairReport(req, report, hard, payload);
        issues = validate(report, payload);
        hard = tagFailures(issues).filter((i) => i.severity === "hard");
        repairLog.push(`attempt ${attempt}: ${hard.length} hard remaining`);
      }
      // If hard contradictions remain, apply the deterministic signal-safe
      // rewrite and downgrade remaining hard issues to soft warnings. The
      // user must never see a regenerate wall. Generation always terminates.
      if (hard.length > 0) {
        const safe = applySignalSafeRewrite(report, payload);
        safeRewriteNotes = safe.notes;
        if (safe.changed) {
          issues = validate(report, payload);
          hard = tagFailures(issues).filter((i) => i.severity === "hard");
        }
        if (hard.length > 0) {
          // Log server-side and force-classify remaining hard issues as soft.
          console.warn(`[generate-audit] unresolved hard contradictions downgraded to soft: ${JSON.stringify(hard)}`);
          issues = issues.map((i) => {
            const isStillHard = classifyFailure(i) === "hard";
            return isStillHard ? { ...i, reason: `${i.reason} (soft-downgraded)` } : i;
          });
        }
      }
    }

    const validation = buildValidationReport(issues);
    (validation as any).repair_log = repairLog;
    (validation as any).signal_safe_rewrites = safeRewriteNotes;
    // Note: validation may still show hard_failures if the model returned non-JSON
    // and there is no report to render. Handle that case below.

    if (!report || typeof report !== "object") {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Model output could not be parsed.",
          raw_report: rawReport,
          validation,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Apply scoring calibration: absent-asset ceilings + data-confidence cap.
    calibrateReport(report, payload);
    const brand_audit_score = computeCalibratedScore(report);
    return new Response(
      JSON.stringify({
        status: "ready",
        brand_audit_score,
        report,
        raw_report: rawReport,
        validation,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e: any) {
    const status = e?.status === 429 || e?.status === 402 ? e.status : 500;
    const message = status === 429
      ? "AI rate limit reached. Try again shortly."
      : status === 402
      ? "AI credits exhausted. Add credits and retry."
      : String(e?.message ?? e);
    return new Response(
      JSON.stringify({ status: "error", error: message }),
      { status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});