import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";
import { precheckGeneration, commitGeneration, limitErrorResponse } from "../_shared/usage.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SYSTEM = `You are MOXIEMO's execution-plan synthesizer. You will be given the user's marketing strategy foundation (positioning, audience, voice, channel, capacity, content pillars, brand archetype, goals).

Generate a complete EXECUTION PLAN that includes:
1. Quarterly content themes (3 quarters, 12 weekly topics each, derived from the user's content pillars)
2. A 30-day rolling content calendar (use today's date as the start date; respect posting frequency)
3. A multi-channel strategy. channelStrategy.primary, .secondary, and .tertiary MUST each be a structured OBJECT (never a plain string) containing: platform (just the channel name like "LinkedIn"), rationale (3-5 short bullet strings), contentStrategy {frequency, types[], tone}, postingSchedule[] {day, time, type, example}, successMetrics {engagementRate, profileViews, connectionRequests, discoveryCallInquiries}, timeAllocation {total, breakdown {contentCreation, engagement, dmConversations}}.
4. Success metrics dashboard (parse the user's success metric into weekly/monthly targets, project lead source breakdown, content performance targets, brand health initial state)
5. A 4-week quick-start action plan (Foundation → Launch → Engagement → Optimization, 4-5 tasks each with realistic estimated times) plus an ongoing weekly routine

Be SPECIFIC and grounded in the foundation. Reference the user's actual ideal client, pillars, archetype, channel — never generic placeholders. Topic angles must progress logically (awareness → understanding → application). Tasks should reference the user's primary channel and positioning.

SUCCESS METRICS COMPLETENESS — ALL SUBSECTIONS REQUIRED:
successMetrics MUST include, all populated, all grounded in THIS founder's foundation (never sample copy, never blank):
- primary.name, primary.target (weekly + monthly for recurring; or a single sell string for launches), primary.leadSources (3-5 items with source + percentage), primary.qualification.highFit / .mediumFit / .lowFit (each with percentage + definition).
- contentPerformance.linkedin (engagementTarget, profileViewsTarget, postsPerWeek) AND contentPerformance.email (openRateTarget, clickRateTarget, sendsPerMonth). Include BOTH channels' targets even if email is secondary; use realistic starter values, never leave empty.
- businessGoals.revenueGrowth AND businessGoals.scalingPlan — one sentence each, specific to this founder's stated goals. MUST be relative and date-free.
- businessGoalMetrics: REQUIRED array of exactly 4 structured goal metrics in table format. e.g. [{label:"Monthly Revenue",value:"$50,000/mo"},{label:"New Clients / Month",value:"3"},{label:"Discovery Calls / Week",value:"3–4"},{label:"Podcast Appearances",value:"1 / month"}]. Ground these in the founder's actual business goal — do NOT use the examples verbatim, derive real values from the foundation.
- brandHealth.voiceConsistency (NOT voiceConsistencyScore), brandHealth.archetypeAlignment, brandHealth.notes (short baseline note). Both scores out of 10, e.g. 8.0, 9.7.

ACTION PLAN FORMAT — STRICT:
Each of week1, week2, week3, week4 MUST be a structured OBJECT with:
  - "title": a short 2-6 word thematic phrase specific to this founder's strategy (e.g. "Foundation & Strategy Lock-in", "Launch & Initial Engagement", "Building Momentum & Conversations", "Analysis & Optimization"). Do NOT prefix with "Week N", "Task:", or any date range. Do NOT include time estimates like "(Est. 10 hours)" in the title. Time estimates belong on individual task lines.
  - "tasks": an array of task objects.
Never return a week as a plain string, markdown block, or without a title.

ongoingRoutine MUST use ARRAYS for daily/weekly/monthly — NOT single objects. Each tier needs multiple tasks:
- daily: array of 2+ task objects [{task:"...",time:"30 min"},{task:"...",time:"30 min"}]
- weekly: array of 3+ task objects [{task:"...",time:"4 hrs"},{task:"...",time:"1.5 hrs"},{task:"...",time:"30 min"}]
- monthly: array of 2+ task objects [{task:"...",time:"2 hrs"},{task:"...",time:"1.5 hrs"}]`;

const SYSTEM_LAUNCH = `You are MOXIEMO's execution-plan synthesizer for a FOUNDER LAUNCHING ONE SPECIFIC OFFER by a HARD TARGET DATE. The plan is a LAUNCH SPRINT, not an evergreen content program.

The target date is the hard guard for the whole plan. You will be told today's date and the target date. Compute the window in weeks and shape everything to land the sell target ON OR BEFORE the target date.

Generate a complete EXECUTION PLAN that includes:
1. quarterlyThemes: use this field to hold LAUNCH PHASES, not calendar quarters. For a roughly 12 week window, produce three phases in this order:
   - Awareness (open the launch, name the problem, seed the offer)
   - Resonance (proof, objections, transformation stories)
   - Invitation and Enrollment (open cart, direct invitations, close on the target date)
   A short optional Post Launch tail phase after the target date is allowed as a fourth entry, but the sprint to the target date is the spine. For very short windows (under 6 weeks) collapse to two phases. For longer windows (over 16 weeks) add a Nurture phase before Invitation. The "quarter" field on each phase MUST be a human phase label with its date range, for example "Awareness (Jul 1 to Jul 28)", NEVER "Q1 2027" or any calendar quarter tag.
   Each phase has weekly contentTopics sized to that phase, not a fixed 12.
   The FINAL phase before or at the target date MUST have its successMetric equal the founder's sell target verbatim ("Sell N unit by Month D, YYYY"). Do NOT file the sell milestone in any phase whose window begins after the target date.
2. contentCalendar: 30 days from today, using the real primary and supporting channels, driving toward the enrollment push, not evergreen education. Weight later days toward invitation and enrollment as the target date approaches.
3. channelStrategy: same object shape as normal (primary, secondary, tertiary), tuned for this launch.
4. successMetrics: primary.name and primary.target should reflect the single sell target (one number, one date). Never emit MRR, "per month", or "New Clients / Month" figures. This is a one time launch.
5. actionPlan: 4 week quick start; week titles reflect launch phases (e.g. "Open the Launch", "Prove the Transformation", "Invite the Warm List", "Close and Enroll").

HARD RULES:
- Never file the sell target in a phase or period that begins after the target date.
- Never use calendar quarter labels ("Q1 2027", "Q4 2026"). Use phase labels with date ranges.
- Never derive or emit a monthly recurring revenue figure anywhere.
- Never use em-dashes. Never use contractions.

SUCCESS METRICS COMPLETENESS — ALL SUBSECTIONS REQUIRED:
successMetrics MUST include, all populated, all grounded in THIS founder's launch (never sample copy, never blank):
- primary.name (short label like "Enrollments sold"), primary.target.total = the founder's sell target string verbatim ("Sell N unit by Month D, YYYY"). Do NOT emit weekly/monthly recurring targets; if you set primary.target.weekly or .monthly at all, they must describe a launch-week pacing count (e.g. "3 seats sold this week"), never MRR.
- primary.leadSources (3-5 items sized to the launch: warm list, referral partners, LinkedIn inbound, etc.), primary.qualification.highFit / .mediumFit / .lowFit (percentage + definition matched to who buys THIS offer).
- contentPerformance.linkedin AND contentPerformance.email — realistic starter targets for the launch window, both channels.
- businessGoals.revenueGrowth = one sentence about the launch revenue (one-time, not MRR); businessGoals.scalingPlan = the next move after this launch closes.
- businessGoals.scalingPlan MUST be relative and date-free. Never use calendar quarter labels ("Q1 2027") or "next quarter" phrasing. Reference the move as relative to launch close ("After a successful launch, plan the next retreat and add a graduate-level offer for continued support.").
- brandHealth.voiceConsistencyScore, brandHealth.archetypeAlignment, brandHealth.notes.

ACTION PLAN FORMAT — STRICT:
Each of week1, week2, week3, week4 MUST be a structured OBJECT with:
  - "title": short 2-6 word phase-aligned phrase.
  - "tasks": array of task objects.
Never return a week as a plain string.`;

function todayISO() { return new Date().toISOString().slice(0, 10); }

// Coerce actionPlan into a strict object shape.
// - If any weekN arrived as a JSON-encoded string (observed from the model on
//   launch prompts), JSON.parse it (handles single- and double-encoding).
// - Remap alternate task keys ("text", "content") to "task".
// - Ensure every task has a stable id.
// This runs BEFORE completeness checks so a well-formed-but-stringified plan
// does not trigger unnecessary retries.
function coerceActionPlan(ap: any): any {
  if (!ap || typeof ap !== "object") return ap;
  for (const n of [1, 2, 3, 4]) {
    const key = `week${n}`;
    let w: any = ap[key];
    if (typeof w === "string") {
      const raw = w.trim();
      try {
        let p: any = JSON.parse(raw);
        if (typeof p === "string") { try { p = JSON.parse(p); } catch { /* keep */ } }
        w = p;
        console.log(`execution-plan: coerced ${key} from JSON string`);
      } catch (e) {
        console.warn(`execution-plan: could not JSON.parse ${key} string:`, String(e));
      }
    }
    if (w && typeof w === "object") {
      // Unwrap accidental { weekN: {...} } nesting.
      if (!w.title && !Array.isArray(w?.tasks) && w[key] && typeof w[key] === "object") {
        w = w[key];
      }
      if (Array.isArray(w.tasks)) {
        w.tasks = w.tasks.map((t: any, i: number) => {
          if (t == null) return { id: `week-${n}-task-${i}`, task: "" };
          if (typeof t === "string") return { id: `week-${n}-task-${i}`, task: t };
          if (typeof t !== "object") return { id: `week-${n}-task-${i}`, task: String(t) };
          const text = t.task ?? t.text ?? t.content ?? t.description ?? "";
          return {
            ...t,
            id: t.id != null ? String(t.id) : `week-${n}-task-${i}`,
            task: typeof text === "string" ? text : String(text ?? ""),
            estimatedTime: t.estimatedTime ?? t.est ?? t.estimated ?? undefined,
          };
        });
      }
      ap[key] = w;
    }
  }
  return ap;
}

function longFormDate(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    if (!isNaN(d.getTime())) return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  const d = new Date(s);
  if (!isNaN(d.getTime()) && /\d/.test(s)) return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return s;
}

function extractTargetDate(strategy: any): string | null {
  const raw = strategy?.enhanced_foundation?.successTarget || strategy?.success_definition || "";
  const iso = String(raw).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // Long form "September 30, 2026"
  const long = String(raw).match(/([A-Za-z]+ \d{1,2},? \d{4})/);
  if (long) {
    const d = new Date(long[1]);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();

  const pre = await precheckGeneration(req);
  if (!pre.allowed) {
    if (pre.error === "unauthorized") return unauthorizedResponse();
    if (pre.error === "limit_reached") return limitErrorResponse(corsHeaders, pre);
    return new Response(JSON.stringify({ error: pre.error ?? "limit_check_failed" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const tStart = Date.now();
  let requestId = "unknown";
  let strategyId = "unknown";
  try {
    const body = await req.json();
    const { strategy } = body || {};
    requestId = typeof body?.requestId === "string" && body.requestId.trim() ? body.requestId.trim() : requestId;
    strategyId = typeof strategy?.id === "string" && strategy.id.trim() ? strategy.id.trim() : strategyId;
    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY missing");

    const ef = strategy?.enhanced_foundation || {};
    const archetypeName = ef.brandArchetype?.name || "—";
    const pillars = (strategy?.content_pillars || []).map((p: any) => typeof p === "string" ? p : (p?.name || "")).filter(Boolean);

    const isLaunch = strategy?.strategy_lane === "offer_gtm";
    const today = todayISO();
    const targetDateIso = isLaunch ? extractTargetDate(strategy) : null;
    console.log("execution-plan: request start", {
      requestId,
      strategyId,
      isLaunch,
      hasExistingActionPlan: !!strategy?.enhanced_foundation?.actionPlan,
      hasExistingMetrics: !!strategy?.enhanced_foundation?.successMetrics,
    });
    let launchContext = "";
    if (isLaunch) {
      const targetLong = targetDateIso ? longFormDate(targetDateIso) : "";
      let weeks = 0;
      if (targetDateIso) {
        const ms = new Date(targetDateIso + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime();
        weeks = Math.max(0, Math.round(ms / (7 * 24 * 3600 * 1000)));
      }
      launchContext = `\n\nLAUNCH CONTEXT (HARD GUARD):
- Today: ${today}
- Target date: ${targetDateIso || "(unknown, treat successTarget string as canonical)"}${targetLong ? ` (${targetLong})` : ""}
- Window: ${weeks || "unknown"} weeks from today to the target date
- Sell target (verbatim): ${ef.successTarget || strategy?.success_definition || "(missing)"}
- The final launch phase MUST close on or before the target date and its successMetric MUST equal the sell target above verbatim. Never file the sell milestone in any period beginning after the target date. Never use calendar quarter labels.`;
    }

    const userBrief = `STRATEGY FOUNDATION

Positioning: ${strategy?.positioning_statement || "—"}
Ideal client: ${strategy?.ideal_client || "—"}
Pain point: ${strategy?.pain_point || "—"}
Transformation: ${strategy?.transformation || "—"}
Voice attributes: ${(strategy?.voice_attributes || []).join(", ") || "—"}
Brand archetype: ${archetypeName}
Content pillars: ${pillars.join(" | ") || "—"}
Primary channel: ${strategy?.primary_channel || "—"}
Posting frequency: ${strategy?.posting_frequency || "—"}
Time capacity: ${strategy?.time_capacity || "—"}
Success metric: ${strategy?.success_definition || "—"}
Business goal: ${strategy?.business_goal || "—"}

Today's date: ${today}${launchContext}`;

    const tFirst = Date.now();
    console.log("execution-plan: first-pass dispatch", { requestId, strategyId, isLaunch });
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 5000,
        system: isLaunch ? SYSTEM_LAUNCH : SYSTEM,
        messages: [{ role: "user", content: userBrief }],
        tools: [{
          name: "save_execution_plan",
          description: "Save the synthesized execution plan: quarterly themes, content calendar, channel strategy, success metrics, action plan.",
          input_schema: {
              type: "object",
              properties: {
                quarterlyThemes: {
                  type: "array",
                  description: "Exactly 3 quarterly themes, one per content pillar (cycle if fewer pillars).",
                  items: {
                    type: "object",
                    properties: {
                      quarter: { type: "string", description: "e.g. Q2 2026" },
                      theme: { type: "string" },
                      overview: { type: "string" },
                      strategicRationale: { type: "string" },
                      contentTopics: {
                        type: "array",
                        description: "Exactly 12 weekly topics, progressing awareness → understanding → application.",
                        items: {
                          type: "object",
                          properties: {
                            week: { type: "number" },
                            topic: { type: "string" },
                            angle: { type: "string" },
                            contentType: { type: "string" },
                            keyMessage: { type: "string" },
                          },
                          required: ["week", "topic", "angle", "contentType", "keyMessage"],
                        },
                      },
                      contentMix: {
                        type: "object",
                        properties: {
                          linkedin: { type: "string" },
                          email: { type: "string" },
                          podcast: { type: "string" },
                        },
                      },
                      successMetric: { type: "string" },
                      cta: { type: "string" },
                      businessGoal: { type: "string", description: "One sentence: how this quarter advances the founder's stated business goal." },
                    },
                    required: ["quarter", "theme", "overview", "strategicRationale", "contentTopics", "successMetric", "businessGoal"],
                  },
                },
                contentCalendar: {
                  type: "array",
                  description: "30 days of scheduled content from today, respecting posting frequency.",
                  items: {
                    type: "object",
                    properties: {
                      date: { type: "string", description: "YYYY-MM-DD" },
                      day: { type: "string" },
                      channel: { type: "string", description: "Platform name e.g. LinkedIn, Email, Google Business Profile" },
                      platform: { type: "string" },
                      contentType: { type: "string" },
                      topic: { type: "string" },
                      theme: { type: "string" },
                      week: { type: "number" },
                      status: { type: "string", description: "draft_ready or needs_generation" },
                      estimatedLength: { type: "string" },
                    },
                    required: ["date", "day", "platform", "contentType", "topic", "week", "status"],
                  },
                },
                channelStrategy: {
                  type: "object",
                  description: "Each of primary/secondary/tertiary MUST be a rich object (not a string) with platform, rationale (3-5 bullets), contentStrategy, postingSchedule, successMetrics, timeAllocation.",
                  properties: {
                    primary: {
                      type: "object",
                      properties: {
                        platform: { type: "string" },
                        rationale: { type: "array", items: { type: "string" } },
                        contentStrategy: {
                          type: "object",
                          properties: {
                            frequency: { type: "string" },
                            types: { type: "array", items: { type: "string" } },
                            tone: { type: "string" },
                          },
                        },
                        postingSchedule: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              day: { type: "string" },
                              time: { type: "string" },
                              type: { type: "string" },
                              example: { type: "string" },
                            },
                            required: ["day", "type"],
                          },
                        },
                        successMetrics: {
                          type: "object",
                          properties: {
                            engagementRate: { type: "string" },
                            profileViews: { type: "string" },
                            connectionRequests: { type: "string" },
                            discoveryCallInquiries: { type: "string" },
                          },
                        },
                        timeAllocation: {
                          type: "object",
                          properties: {
                            total: { type: "string" },
                            breakdown: {
                              type: "object",
                              properties: {
                                contentCreation: { type: "string" },
                                engagement: { type: "string" },
                                dmConversations: { type: "string" },
                              },
                            },
                          },
                        },
                      },
                      required: ["platform", "rationale"],
                    },
                    secondary: {
                      type: "object",
                      properties: {
                        platform: { type: "string" },
                        rationale: { type: "array", items: { type: "string" } },
                        contentStrategy: {
                          type: "object",
                          properties: {
                            frequency: { type: "string" },
                            types: { type: "array", items: { type: "string" } },
                            tone: { type: "string" },
                          },
                        },
                        postingSchedule: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              day: { type: "string" },
                              time: { type: "string" },
                              type: { type: "string" },
                              example: { type: "string" },
                            },
                            required: ["day", "type"],
                          },
                        },
                        successMetrics: {
                          type: "object",
                          properties: {
                            engagementRate: { type: "string" },
                            profileViews: { type: "string" },
                            connectionRequests: { type: "string" },
                            discoveryCallInquiries: { type: "string" },
                          },
                        },
                        timeAllocation: {
                          type: "object",
                          properties: {
                            total: { type: "string" },
                            breakdown: {
                              type: "object",
                              properties: {
                                contentCreation: { type: "string" },
                                engagement: { type: "string" },
                                dmConversations: { type: "string" },
                              },
                            },
                          },
                        },
                      },
                      required: ["platform", "rationale"],
                    },
                    tertiary: {
                      type: "object",
                      properties: {
                        platform: { type: "string" },
                        rationale: { type: "array", items: { type: "string" } },
                        contentStrategy: {
                          type: "object",
                          properties: {
                            frequency: { type: "string" },
                            types: { type: "array", items: { type: "string" } },
                            tone: { type: "string" },
                          },
                        },
                        postingSchedule: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              day: { type: "string" },
                              time: { type: "string" },
                              type: { type: "string" },
                              example: { type: "string" },
                            },
                            required: ["day", "type"],
                          },
                        },
                        successMetrics: {
                          type: "object",
                          properties: {
                            engagementRate: { type: "string" },
                            profileViews: { type: "string" },
                            connectionRequests: { type: "string" },
                            discoveryCallInquiries: { type: "string" },
                          },
                        },
                        timeAllocation: {
                          type: "object",
                          properties: {
                            total: { type: "string" },
                            breakdown: {
                              type: "object",
                              properties: {
                                contentCreation: { type: "string" },
                                engagement: { type: "string" },
                                dmConversations: { type: "string" },
                              },
                            },
                          },
                        },
                      },
                      required: ["platform", "rationale"],
                    },
                    totalTimeWithMOXIE: {
                      type: "object",
                      properties: {
                        before: { type: "string" },
                        after: { type: "string" },
                        freed: { type: "string" },
                        useFreedTimeFor: { type: "string" },
                      },
                    },
                  },
                  required: ["primary"],
                },
                successMetrics: {
                  type: "object",
                  properties: {
                    primary: {
                      type: "object",
                      properties: {
                        name: { type: "string" },
                        target: {
                          type: "object",
                          properties: { weekly: { type: "string" }, monthly: { type: "string" } },
                        },
                        leadSources: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              source: { type: "string" },
                              percentage: { type: "number" },
                              perWeek: { type: "string" },
                            },
                            required: ["source", "percentage"],
                          },
                        },
                        qualification: {
                          type: "object",
                          properties: {
                            highFit: { type: "object", properties: { percentage: { type: "number" }, definition: { type: "string" } } },
                            mediumFit: { type: "object", properties: { percentage: { type: "number" }, definition: { type: "string" } } },
                            lowFit: { type: "object", properties: { percentage: { type: "number" }, definition: { type: "string" } } },
                          },
                        },
                      },
                      required: ["name", "target"],
                    },
                    contentPerformance: {
                      type: "object",
                      properties: {
                        linkedin: {
                          type: "object",
                          properties: { engagementTarget: { type: "string" }, profileViewsTarget: { type: "string" }, postsPerWeek: { type: "string" } },
                        },
                        email: {
                          type: "object",
                          properties: { openRateTarget: { type: "string" }, clickRateTarget: { type: "string" }, sendsPerMonth: { type: "string" } },
                        },
                      },
                    },
                    businessGoals: {
                      type: "object",
                      properties: {
                        revenueGrowth: { type: "string" },
                        scalingPlan: { type: "string" },
                      },
                    },
                    businessGoalMetrics: {
                      type: "array",
                      description: "Exactly 4 key business goal metrics in a table format, grounded in the founder's stated goals. e.g. Monthly Revenue/$50,000/mo, New Clients/Month/3, Discovery Calls/Week/3-4, Podcast Appearances/1 per month.",
                      items: {
                        type: "object",
                        properties: {
                          label: { type: "string", description: "e.g. Monthly Revenue, New Clients / Month" },
                          value: { type: "string", description: "e.g. $50,000/mo, 3, 3-4" },
                        },
                        required: ["label", "value"],
                      },
                    },
                    brandHealth: {
                      type: "object",
                      properties: {
                        voiceConsistency: { type: "number", description: "Score out of 10 e.g. 8.0" },
                        archetypeAlignment: { type: "number", description: "Score out of 10 e.g. 9.7" },
                        notes: { type: "string" },
                      },
                    },
                  },
                  required: ["primary"],
                },
                actionPlan: {
                  type: "object",
                  properties: {
                    week1: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week2: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week3: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week4: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    ongoingRoutine: {
                      type: "object",
                      description: "Each tier is an ARRAY of task objects — daily must have 2+ tasks, weekly 3+ tasks, monthly 2+ tasks.",
                      properties: {
                        daily: { type: "array", items: { type: "object", properties: { task: { type: "string" }, time: { type: "string" } }, required: ["task", "time"] } },
                        weekly: { type: "array", items: { type: "object", properties: { task: { type: "string" }, time: { type: "string" } }, required: ["task", "time"] } },
                        monthly: { type: "array", items: { type: "object", properties: { task: { type: "string" }, time: { type: "string" } }, required: ["task", "time"] } },
                        totalTimePerWeek: { type: "string" },
                      },
                    },
                  },
                  required: ["week1", "week2", "week3", "week4"],
                },
              },
              required: ["quarterlyThemes", "contentCalendar", "channelStrategy", "successMetrics", "actionPlan"],
          },
        }],
        tool_choice: { type: "tool", name: "save_execution_plan" },
      }),
    });

    if (!res.ok) {
      const t = await res.text();
      console.error("execution-plan error", { requestId, strategyId, status: res.status, body: t });
      if (res.status === 429) return new Response(JSON.stringify({ error: "Rate limit reached, try again in a moment." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ error: "AI error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const data = await res.json();
    const toolBlock = data?.content?.find((b: any) => b.type === "tool_use");
    const args = toolBlock?.input;
    let parsed = args ? (typeof args === "string" ? JSON.parse(args) : args) : {};
    const firstPassMs = Date.now() - tFirst;
    console.log(`execution-plan: first-pass ${firstPassMs}ms (isLaunch=${isLaunch})`);

    // Coerce action plan BEFORE completeness checks so stringified weeks and
    // "text"-keyed tasks do not trigger a false-positive retry.
    try {
      parsed.actionPlan = coerceActionPlan(parsed?.actionPlan);
    } catch (e) {
      console.error("execution-plan: coerceActionPlan threw", String(e));
    }

    // Validate action plan week titles. If any are missing/empty, retry once
    // with a reinforced reminder targeting only the action plan.
    const missingTitles = (ap: any): number[] => {
      const bad: number[] = [];
      for (const n of [1, 2, 3, 4]) {
        const w = ap?.[`week${n}`];
        const t = w && typeof w === "object" ? w.title : null;
        if (!t || typeof t !== "string" || !t.trim()) bad.push(n);
      }
      return bad;
    };
    // Trigger action plan retry when either titles are missing OR any week has
    // no non-empty tasks. Previously we only retried on missing titles, so a
    // response with titles but empty tasks (observed on the launch prompt) fell
    // through and produced an empty Action Plan tab.
    const missingTasks = (ap: any): number[] => {
      const bad: number[] = [];
      for (const n of [1, 2, 3, 4]) {
        const w = ap?.[`week${n}`];
        const tasks = Array.isArray(w?.tasks) ? w.tasks : [];
        const hasReal = tasks.some((t: any) => t && typeof t.task === "string" && t.task.trim().length > 0);
        if (!hasReal) bad.push(n);
      }
      return bad;
    };
    const badTitles = missingTitles(parsed?.actionPlan);
    const badTasks = missingTasks(parsed?.actionPlan);
    let bad = Array.from(new Set([...badTitles, ...badTasks])).sort();
    if (bad.length > 0) {
      const apPreview = (() => { try { return JSON.stringify(parsed?.actionPlan ?? null).slice(0, 500); } catch { return "(unstringifiable)"; } })();
      console.error("execution-plan: missing week titles/tasks", {
        requestId,
        strategyId,
        weeks: bad,
        badTitles,
        badTasks,
        preview: apPreview,
      });
      // Targeted retry: regenerate only the action plan section.
      const tApRetry = Date.now();
      const retryRes = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 4096,
          system: isLaunch ? SYSTEM_LAUNCH : SYSTEM,
          messages: [
            { role: "user", content: userBrief },
            { role: "assistant", content: "I'll regenerate only the action plan." },
            { role: "user", content: `RETRY: your previous actionPlan response was incomplete for week(s) ${bad.join(", ")} (missing title or empty/missing tasks). Regenerate ONLY the actionPlan. Every week MUST have a short 2-6 word thematic title AND a "tasks" array of 4-6 items where EACH task has non-empty "id", "task" (the full task sentence, specific to THIS founder's strategy), and "estimatedTime". Do NOT return weeks as strings and do NOT return empty task objects.` },
          ],
          tools: [{
            name: "save_action_plan",
            description: "Save only the action plan (4 weeks + ongoing routine).",
            input_schema: {
              type: "object",
              properties: {
                actionPlan: {
                  type: "object",
                  properties: {
                    week1: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week2: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week3: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                    week4: { type: "object", properties: { title: { type: "string" }, tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" }, task: { type: "string" }, estimatedTime: { type: "string" }, linkedContent: { type: "string" } }, required: ["id", "task", "estimatedTime"] } } }, required: ["title", "tasks"] },
                  },
                  required: ["week1", "week2", "week3", "week4"],
                },
              },
              required: ["actionPlan"],
            },
          }],
          tool_choice: { type: "tool", name: "save_action_plan" },
        }),
      });
      if (retryRes.ok) {
        const rd = await retryRes.json();
        const retryToolBlock = rd?.content?.find((b: any) => b.type === "tool_use");
        const rArgs = retryToolBlock?.input;
        const rParsed = rArgs ? (typeof rArgs === "string" ? JSON.parse(rArgs) : rArgs) : {};
        // Coerce retry payload too — same model, same failure mode possible.
        try { rParsed.actionPlan = coerceActionPlan(rParsed?.actionPlan); } catch { /* ignore */ }
        if (rParsed?.actionPlan) {
          // Merge per-week: only overwrite fields that improve the original.
          // Never drop real tasks in favor of empty/missing ones from the retry.
          const merged: any = { ...(parsed.actionPlan || {}) };
          const taskHasText = (t: any) => t && typeof t.task === "string" && t.task.trim().length > 0;
          for (const n of [1, 2, 3, 4]) {
            const key = `week${n}`;
            const orig = merged[key];
            const next = rParsed.actionPlan[key];
            if (!next || typeof next !== "object") continue;
            const origTasks = Array.isArray(orig?.tasks) ? orig.tasks.filter(taskHasText) : [];
            const nextTasks = Array.isArray(next?.tasks) ? next.tasks.filter(taskHasText) : [];
            const chosenTasks = nextTasks.length >= origTasks.length ? nextTasks : origTasks;
            const chosenTitle = (typeof next.title === "string" && next.title.trim())
              ? next.title.trim()
              : (typeof orig?.title === "string" ? orig.title : "");
            merged[key] = { ...(orig || {}), ...next, title: chosenTitle, tasks: chosenTasks };
          }
          parsed.actionPlan = merged;
          const stillBad = missingTitles(parsed.actionPlan);
        if (stillBad.length > 0) console.error("execution-plan: retry still missing titles", { requestId, strategyId, stillBad });
        }
      } else {
        console.error("execution-plan: retry failed", { requestId, strategyId, status: retryRes.status, body: await retryRes.text() });
      }
      console.log(`execution-plan: actionPlan retry ${Date.now() - tApRetry}ms`);
    } else {
      console.log("execution-plan: actionPlan first-pass complete, no retry");
    }

    // Final safety net: strip any tasks with empty text so the UI never renders
    // blank rows, and log if a week has zero valid tasks after all retries.
    if (parsed?.actionPlan) {
      for (const n of [1, 2, 3, 4]) {
        const key = `week${n}`;
        const w = parsed.actionPlan[key];
        if (w && Array.isArray(w.tasks)) {
          const cleaned = w.tasks.filter((t: any) => t && typeof t.task === "string" && t.task.trim().length > 0);
          if (cleaned.length !== w.tasks.length) {
            console.warn(`execution-plan: dropped ${w.tasks.length - cleaned.length} empty tasks from ${key}`);
          }
          w.tasks = cleaned;
          if (cleaned.length === 0) console.error(`execution-plan: ${key} has zero tasks after synthesis`);
        }
      }
    }

    // ================================================================
    // SUCCESS METRICS COMPLETENESS — retry any empty required subsection.
    // The UI has six required blocks; a partial response would render
    // headers with no body. We retry once and merge per-subsection,
    // never overwriting a populated section with an empty one.
    // ================================================================
    const smMissing = (sm: any): string[] => {
      const miss: string[] = [];
      const p = sm?.primary || {};
      if (!p.name || !p.target) miss.push("primary");
      if (!Array.isArray(p.leadSources) || p.leadSources.length === 0) miss.push("leadSources");
      const q = p.qualification || {};
      if (!q.highFit?.percentage && !q.mediumFit?.percentage && !q.lowFit?.percentage) miss.push("qualification");
      const cp = sm?.contentPerformance || {};
      const cpLi = cp.linkedin || {}, cpEm = cp.email || {};
      const cpEmpty = !cpLi.engagementTarget && !cpLi.profileViewsTarget && !cpLi.postsPerWeek
                   && !cpEm.openRateTarget && !cpEm.clickRateTarget && !cpEm.sendsPerMonth;
      if (cpEmpty) miss.push("contentPerformance");
      const bg = sm?.businessGoals || {};
      if (!bg.revenueGrowth && !bg.scalingPlan) miss.push("businessGoals");
      const bh = sm?.brandHealth || {};
      if (bh.voiceConsistencyScore == null && bh.archetypeAlignment == null && !bh.notes) miss.push("brandHealth");
      return miss;
    };

    let smMiss = smMissing(parsed?.successMetrics);
    if (smMiss.length > 0) {
      console.error("execution-plan: missing successMetrics subsections", { requestId, strategyId, missing: smMiss });
      const tSmRetry = Date.now();
      const smRetry = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 4096,
          system: isLaunch ? SYSTEM_LAUNCH : SYSTEM,
          messages: [
            { role: "user", content: userBrief },
            { role: "assistant", content: "I'll regenerate only the success metrics." },
            { role: "user", content: `RETRY: your previous successMetrics response was missing or empty for: ${smMiss.join(", ")}. Regenerate ONLY the successMetrics object with ALL of these subsections populated: primary (name, target, leadSources with 3-5 items, qualification.highFit/.mediumFit/.lowFit each with percentage AND definition), contentPerformance.linkedin AND contentPerformance.email (all target fields), businessGoals.revenueGrowth AND businessGoals.scalingPlan, brandHealth.voiceConsistencyScore + archetypeAlignment + notes. Ground every value in THIS founder's foundation. Do NOT return empty objects.` },
          ],
          tools: [{
            name: "save_success_metrics",
            description: "Save the successMetrics object only. Every subsection listed as missing MUST be populated with values grounded in the founder's foundation.",
            input_schema: {
                type: "object",
                properties: {
                  successMetrics: {
                    type: "object",
                    properties: {
                      primary: {
                        type: "object",
                        properties: {
                          name: { type: "string" },
                          target: {
                            type: "object",
                            properties: {
                              weekly: { type: "string" },
                              monthly: { type: "string" },
                              total: { type: "string" },
                            },
                          },
                          leadSources: {
                            type: "array",
                            description: "3-5 items grounded in this founder's channels.",
                            items: {
                              type: "object",
                              properties: {
                                source: { type: "string" },
                                percentage: { type: "number" },
                                perWeek: { type: "string" },
                              },
                              required: ["source", "percentage"],
                            },
                          },
                          qualification: {
                            type: "object",
                            description: "REQUIRED. All three tiers, each with percentage and definition specific to who buys THIS offer.",
                            properties: {
                              highFit: {
                                type: "object",
                                properties: { percentage: { type: "number" }, definition: { type: "string" } },
                                required: ["percentage", "definition"],
                              },
                              mediumFit: {
                                type: "object",
                                properties: { percentage: { type: "number" }, definition: { type: "string" } },
                                required: ["percentage", "definition"],
                              },
                              lowFit: {
                                type: "object",
                                properties: { percentage: { type: "number" }, definition: { type: "string" } },
                                required: ["percentage", "definition"],
                              },
                            },
                            required: ["highFit", "mediumFit", "lowFit"],
                          },
                        },
                      },
                      contentPerformance: {
                        type: "object",
                        properties: {
                          linkedin: {
                            type: "object",
                            properties: {
                              engagementTarget: { type: "string" },
                              profileViewsTarget: { type: "string" },
                              postsPerWeek: { type: "string" },
                            },
                          },
                          email: {
                            type: "object",
                            properties: {
                              openRateTarget: { type: "string" },
                              clickRateTarget: { type: "string" },
                              sendsPerMonth: { type: "string" },
                            },
                          },
                        },
                      },
                      businessGoals: {
                        type: "object",
                        description: "REQUIRED. Both fields, one sentence each, specific to this founder.",
                        properties: {
                          revenueGrowth: { type: "string" },
                          scalingPlan: { type: "string" },
                        },
                        required: ["revenueGrowth", "scalingPlan"],
                      },
                      businessGoalMetrics: {
                        type: "array",
                        description: "Exactly 4 key business goal metrics in table format, grounded in the founder's stated goals.",
                        items: {
                          type: "object",
                          properties: {
                            label: { type: "string" },
                            value: { type: "string" },
                          },
                          required: ["label", "value"],
                        },
                      },
                      brandHealth: {
                        type: "object",
                        properties: {
                          voiceConsistency: { type: "number", description: "Score out of 10 e.g. 8.0" },
                          archetypeAlignment: { type: "number", description: "Score out of 10 e.g. 9.7" },
                          notes: { type: "string" },
                        },
                      },
                    },
                    required: ["primary", "contentPerformance", "businessGoals", "businessGoalMetrics", "brandHealth"],
                  },
                },
                required: ["successMetrics"],
            },
          }],
          tool_choice: { type: "tool", name: "save_success_metrics" },
        }),
      });
      if (smRetry.ok) {
        const rd = await smRetry.json();
        const smToolBlock = rd?.content?.find((b: any) => b.type === "tool_use");
        const rArgs = smToolBlock?.input;
        const rParsed = rArgs ? (typeof rArgs === "string" ? JSON.parse(rArgs) : rArgs) : {};
        const nextSm = rParsed?.successMetrics;
        if (nextSm && typeof nextSm === "object") {
          const prev = parsed.successMetrics || {};
          const nonEmpty = (v: any) => {
            if (v == null) return false;
            if (typeof v === "string") return v.trim().length > 0;
            if (Array.isArray(v)) return v.length > 0;
            if (typeof v === "object") return Object.keys(v).length > 0;
            return true;
          };
          const pickBetter = (a: any, b: any) => (nonEmpty(b) ? b : a);
          parsed.successMetrics = {
            primary: {
              ...(prev.primary || {}),
              ...(nextSm.primary || {}),
              name: pickBetter(prev.primary?.name, nextSm.primary?.name),
              target: pickBetter(prev.primary?.target, nextSm.primary?.target),
              leadSources: pickBetter(prev.primary?.leadSources, nextSm.primary?.leadSources),
              qualification: pickBetter(prev.primary?.qualification, nextSm.primary?.qualification),
            },
            contentPerformance: pickBetter(prev.contentPerformance, nextSm.contentPerformance),
            businessGoals: pickBetter(prev.businessGoals, nextSm.businessGoals),
            brandHealth: pickBetter(prev.brandHealth, nextSm.brandHealth),
          };
          smMiss = smMissing(parsed.successMetrics);
          if (smMiss.length > 0) console.error("execution-plan: successMetrics retry still missing", { requestId, strategyId, missing: smMiss });
        }
      } else {
        console.error("execution-plan: successMetrics retry failed", { requestId, strategyId, status: smRetry.status, body: await smRetry.text() });
      }
      console.log(`execution-plan: successMetrics retry ${Date.now() - tSmRetry}ms`);
    } else {
      console.log("execution-plan: successMetrics first-pass complete, no retry");
    }

    // Report completeness so the client can decide to swap or hold.
    const actionPlanEmpty = !parsed?.actionPlan || [1,2,3,4].some((n) => {
      const w = parsed.actionPlan[`week${n}`];
      return !w || !Array.isArray(w.tasks) || w.tasks.length === 0;
    });
    (parsed as any)._completeness = {
      successMetricsMissing: smMiss,
      actionPlanEmpty,
    };

    // ── Persist directly to DB before returning ──────────────────────
    // This ensures data is saved even if the HTTP response times out (546).
    // The client will refetch from DB if the response body is lost.
    try {
      const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      if (svcKey && supabaseUrl && strategyId !== "unknown") {
        const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.45.0");
        const admin = createClient(supabaseUrl, svcKey, { auth: { persistSession: false } });
        // Fetch current enhanced_foundation to merge (not overwrite unrelated keys).
        const { data: row } = await admin
          .from("strategies")
          .select("enhanced_foundation")
          .eq("id", strategyId)
          .single();
        const existing = (row?.enhanced_foundation as Record<string, unknown>) || {};
        const merged = {
          ...existing,
          quarterlyThemes: parsed.quarterlyThemes,
          contentCalendar: parsed.contentCalendar,
          channelStrategy: parsed.channelStrategy,
          successMetrics: parsed.successMetrics,
          actionPlan: parsed.actionPlan,
        };
        const { error: dbErr } = await admin
          .from("strategies")
          .update({ enhanced_foundation: merged, updated_at: new Date().toISOString() })
          .eq("id", strategyId);
        if (dbErr) {
          console.error("execution-plan: DB persist failed", { strategyId, error: dbErr.message });
        } else {
          console.log("execution-plan: DB persist OK", { strategyId });
        }
      }
    } catch (dbE) {
      console.error("execution-plan: DB persist threw", String(dbE));
    }

    await commitGeneration(req, { platform: "execution-plan", campaignId: strategyId !== "unknown" ? strategyId : null, preview: "execution plan generated" });

    console.log(`execution-plan: TOTAL ${Date.now() - tStart}ms`, { requestId, strategyId });
    return new Response(JSON.stringify(parsed), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("execution-plan: fatal", { requestId, strategyId, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
