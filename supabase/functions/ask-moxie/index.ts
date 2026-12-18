// ask-moxie — Strategy-aware Q&A chat for logged-in users (MoxieFloatButton).
// Reads the user's real strategy (scoped by verified brand_id or user_id) and
// streams concise marketing advice in SSE format matching the client reader.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCorsHeaders, requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse(cors);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "ai_not_configured" }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const requestedBrandId = typeof body?.brand_id === "string" && body.brand_id ? body.brand_id : null;

    const messages = rawMessages
      .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string" && m.content.trim())
      .slice(-16)
      .map((m: any) => ({ role: m.role as "user" | "assistant", content: m.content.trim().slice(0, 4000) }));

    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      return new Response(JSON.stringify({ error: "messages_required" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    let verifiedBrandId: string | null = null;
    if (requestedBrandId) {
      const { data: b } = await admin
        .from("brands")
        .select("id")
        .eq("id", requestedBrandId)
        .eq("owner_id", authUser.id)
        .maybeSingle();
      verifiedBrandId = b?.id ?? null;
    }

    const stratQ = admin
      .from("strategies")
      .select("positioning_statement, ideal_client, pain_point, primary_channel, content_pillars, brand_voice, business_goal");
    const { data: strat } = await (verifiedBrandId
      ? stratQ.eq("brand_id", verifiedBrandId)
      : stratQ.eq("user_id", authUser.id)
    ).maybeSingle();

    const contextLines = [
      strat?.positioning_statement ? `Positioning: ${strat.positioning_statement}` : "",
      strat?.ideal_client ? `Ideal client: ${strat.ideal_client}` : "",
      strat?.pain_point ? `Pain point: ${strat.pain_point}` : "",
      strat?.primary_channel ? `Primary channel: ${strat.primary_channel}` : "",
      strat?.brand_voice ? `Brand voice: ${strat.brand_voice}` : "",
      strat?.business_goal ? `Business goal: ${strat.business_goal}` : "",
      Array.isArray(strat?.content_pillars)
        ? `Pillars: ${strat.content_pillars.map((p: any) => typeof p === "string" ? p : p?.name).filter(Boolean).join(", ")}`
        : "",
    ].filter(Boolean);

    const systemPrompt = `You are Moxie, MOXIEMO's concise, pragmatic marketing strategist inside the logged-in app.
Help the founder with strategy, content ideas, positioning, hooks, campaigns, and next moves.
Keep answers sharp, practical, and tailored to their strategy below. Do NOT run a discovery interview or output internal tags.

${contextLines.length ? `USER STRATEGY CONTEXT:\n${contextLines.join("\n")}` : "No strategy saved yet — give clear, general founder marketing advice and suggest completing Start Here when helpful."}`;

    const upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 700,
        stream: true,
        system: systemPrompt,
        messages,
      }),
    });

    if (!upstream.ok || !upstream.body) {
      return new Response(JSON.stringify({ error: "ai_unavailable" }), {
        status: 502,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstream.body!.getReader();
        let buf = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              const raw = line.slice(6).trim();
              if (!raw || raw === "[DONE]") continue;
              try {
                const evt = JSON.parse(raw);
                if (evt.type === "content_block_delta" && evt.delta?.text) {
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: evt.delta.text } }] })}\n\n`),
                  );
                }
              } catch { /* ignore malformed chunk */ }
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        } catch {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "error", message: "Stream interrupted — please retry." })}\n\n`),
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        ...cors,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
    });
  } catch (e) {
    console.error("[ask-moxie] error:", e);
    return new Response(JSON.stringify({ error: "internal_error" }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});

