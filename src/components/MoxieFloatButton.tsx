import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X, Send, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import moxieIcon from "@/assets/moxie/moxie-icon.svg";

type Msg = { role: "user" | "assistant"; content: string };

export function MoxieFloatButton() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // The first message is a frontend-only greeting — not sent to the API.
  const GREETING = "Hey! I'm Moxie — your AI marketing strategist. Ask me anything about your strategy, content, or next moves.";
  const [messages, setMessages] = useState<Msg[]>([
    { role: "assistant", content: GREETING },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  async function send() {
    const text = input.trim();
    if (!text || sending || !user) return;
    setInput("");
    const userMsg: Msg = { role: "user", content: text };
    const updatedMsgs = [...messages, userMsg];
    setMessages(updatedMsgs);
    setSending(true);

    // Collect the assistant reply index for in-place streaming update
    const replyIdx = updatedMsgs.length;
    setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
      const supabaseKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string;
      const res = await fetch(`${supabaseUrl}/functions/v1/ask-moxie`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(supabaseKey ? { apikey: supabaseKey } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: updatedMsgs.slice(1),
          ...(brandId ? { brand_id: brandId } : {}),
        }),
      });

      if (!res.ok || !res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let assembled = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") break;
          try {
            const parsed = JSON.parse(payload) as {
              type?: string;
              message?: string;
              choices?: Array<{ delta?: { content?: string } }>;
            };
            if (parsed.type === "error") {
              assembled = parsed.message || "Something went wrong — please try again.";
              setMessages((prev) => {
                const copy = [...prev];
                copy[replyIdx] = { role: "assistant", content: assembled };
                return copy;
              });
              break;
            }
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              assembled += delta;
              setMessages((prev) => {
                const copy = [...prev];
                copy[replyIdx] = { role: "assistant", content: assembled };
                return copy;
              });
              if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
            }
          } catch { /* skip non-JSON lines */ }
        }
      }

      if (!assembled) {
        setMessages((prev) => {
          const copy = [...prev];
          copy[replyIdx] = { role: "assistant", content: "I couldn't get a response. Try the full chat on the Discovery page." };
          return copy;
        });
      }
    } catch {
      setMessages((prev) => {
        const copy = [...prev];
        copy[replyIdx] = { role: "assistant", content: "Something went wrong. Try asking in the full chat on the Discovery page." };
        return copy;
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {/* Floating button */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close Moxie" : "Chat with Moxie"}
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 60,
          width: 52,
          height: 52,
          borderRadius: "50%",
          background: "#FF6B5C",
          border: "none",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 4px 16px rgba(255,107,92,0.45)",
          transition: "transform 150ms ease, box-shadow 150ms ease",
        }}
        onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = "scale(1.08)"; }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = "scale(1)"; }}
      >
        {open ? (
          <X size={22} color="#fff" />
        ) : (
          <img src={moxieIcon} alt="Moxie" style={{ width: 32, height: 32 }} />
        )}
      </button>

      {/* Chat panel */}
      {open && (
        <div
          style={{
            position: "fixed",
            bottom: 88,
            right: 24,
            zIndex: 60,
            width: 320,
            maxHeight: "60vh",
            background: "#FFFFFF",
            borderRadius: 16,
            boxShadow: "0 8px 40px rgba(0,0,0,0.14)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* Header */}
          <div style={{ padding: "14px 16px", background: "#FF6B5C", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img src={moxieIcon} alt="" style={{ width: 28, height: 28 }} />
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>Moxie</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.8)" }}>Your AI marketing strategist</div>
              </div>
            </div>
            <button
              onClick={() => navigate("/app/discovery")}
              style={{ background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 6, padding: "4px 10px", fontSize: 11, color: "#fff", cursor: "pointer", fontWeight: 600 }}
            >
              Full chat →
            </button>
          </div>

          {/* Body */}
          <div
            ref={bodyRef}
            style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", flexDirection: "column", gap: 10 }}
          >
            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  background: m.role === "user" ? "#FF6B5C" : "#F7F5F1",
                  color: m.role === "user" ? "#fff" : "#15171C",
                  borderRadius: m.role === "user" ? "12px 12px 2px 12px" : "12px 12px 12px 2px",
                  padding: "10px 14px",
                  fontSize: 13,
                  lineHeight: 1.5,
                  maxWidth: "85%",
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                }}
              >
                {m.content}
              </div>
            ))}
            {sending && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", background: "#F7F5F1", borderRadius: "12px 12px 12px 2px", alignSelf: "flex-start" }}>
                <Loader2 size={12} style={{ animation: "spin 1s linear infinite", color: "#FF6B5C" }} />
                <span style={{ fontSize: 12, color: "#6B6860" }}>Thinking…</span>
              </div>
            )}
          </div>

          {/* Input */}
          <div style={{ padding: "10px 12px", borderTop: "1px solid #ECEAE5", display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
              placeholder="Ask Moxie anything…"
              disabled={sending}
              style={{
                flex: 1,
                border: "1px solid #ECEAE5",
                borderRadius: 20,
                padding: "8px 14px",
                fontSize: 13,
                outline: "none",
                background: "#F7F5F1",
                color: "#15171C",
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = "#FF6B5C"; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = "#ECEAE5"; }}
            />
            <button
              onClick={() => void send()}
              disabled={!input.trim() || sending}
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                background: input.trim() && !sending ? "#FF6B5C" : "#E8E4DD",
                border: "none",
                cursor: input.trim() && !sending ? "pointer" : "not-allowed",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                transition: "background 150ms ease",
              }}
            >
              <Send size={15} color={input.trim() && !sending ? "#fff" : "#aaa"} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
