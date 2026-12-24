import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Pencil, Check, X, Plus, Upload, Trash2, Globe, Loader2, RefreshCw,
} from "lucide-react";

// ─── design tokens ───────────────────────────────────────────────────────────
const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  warmPaper: "#F4F2ED", white: "#FFFFFF", ink: "#15171C",
  muted: "#6B6B6B", sage: "#B8C5A6", taupe: "#D8CEBD", border: "#E8E4DD",
};
const card: React.CSSProperties = {
  background: C.white, border: `1.5px solid ${C.border}`,
  borderRadius: 16, padding: 24, marginBottom: 16,
};
const sectionLabel: React.CSSProperties = {
  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700,
  letterSpacing: "0.08em", textTransform: "uppercase" as const,
  color: C.muted, marginBottom: 14,
};
const h1Style: React.CSSProperties = {
  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 28,
  fontWeight: 700, color: C.ink, marginBottom: 4,
};
const btnSm: React.CSSProperties = {
  height: 32, padding: "0 14px", borderRadius: 8,
  border: `1.5px solid ${C.border}`, background: C.white,
  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12,
  fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4,
};

// ─── types ────────────────────────────────────────────────────────────────────
type Strategy = Record<string, any>;
type Profile = {
  id: string;
  full_name: string | null;
  business_name: string | null;
  business_type: string | null;
  onboarding_business_type: string | null;
  location: string | null;
  website_url: string | null;
  brand_logo_url: string | null;
  brand_colors: string[] | null;
};
type Connection = {
  platform: string;
  profile_name: string | null;
  connection_type: string | null;
  expires_at: string | null;
};
type Pillar = { name: string; description: string };

// ─── helpers ──────────────────────────────────────────────────────────────────
function normalisePillars(v: unknown): Pillar[] {
  if (!Array.isArray(v)) return [];
  return v.map((el) => {
    if (typeof el === "string") return { name: el, description: "" };
    if (el && typeof el === "object" && "name" in el)
      return { name: (el as any).name ?? "", description: (el as any).description ?? "" };
    return { name: String(el), description: "" };
  });
}
function normaliseToStringArray(v: unknown): string[] {
  if (!v) return [];
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  if (typeof v === "string") return v.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}
function isValidHex(s: string) {
  return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(s.trim());
}

// ─── EditableBlock ─────────────────────────────────────────────────────────────
function EditableBlock({
  label, value, fieldName, strategyId, onSaved,
}: {
  label: string; value: string; fieldName: string;
  strategyId: string; onSaved: (field: string, val: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [hovered, setHovered] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const patch: Record<string, unknown> = { [fieldName]: draft };
    // Keep brand_voice and voice_attributes in sync so every AI generator reads edits.
    if (fieldName === "brand_voice") {
      patch.voice_attributes = draft
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    const { error } = await supabase
      .from("strategies").update(patch as any).eq("id", strategyId);
    setSaving(false);
    if (error) { toast.error("Save failed"); return; }
    onSaved(fieldName, draft);
    setEditing(false);
    toast.success("Saved");
  };

  return (
    <div
      style={{ ...card, position: "relative" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={sectionLabel}>{label}</div>
      {editing ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            style={{
              width: "100%", fontFamily: "'DM Sans',sans-serif", fontSize: 14,
              color: C.ink, border: `1.5px solid ${C.coral}`, borderRadius: 8,
              padding: "10px 12px", resize: "vertical", outline: "none", boxSizing: "border-box",
            }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={save} disabled={saving}
              style={{ ...btnSm, background: C.coral, color: "#fff", border: "none" }}>
              <Check size={12} /> {saving ? "Saving…" : "Save"}
            </button>
            <button onClick={() => { setEditing(false); setDraft(value); }} style={btnSm}>
              <X size={12} /> Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.6, margin: 0 }}>
            {value || <span style={{ color: C.muted, fontStyle: "italic" }}>Not set</span>}
          </p>
          {hovered && (
            <button
              onClick={() => { setDraft(value); setEditing(true); }}
              style={{ position: "absolute", top: 16, right: 16, background: "transparent", border: "none", cursor: "pointer", color: C.muted }}
            >
              <Pencil size={14} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ─── LogoUploader ─────────────────────────────────────────────────────────────
function LogoUploader({
  userId, currentUrl, onSaved,
}: {
  userId: string; currentUrl: string | null; onSaved: (url: string | null) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(currentUrl);

  useEffect(() => { setPreview(currentUrl); }, [currentUrl]);

  const upload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Images only (JPEG, PNG, WebP, SVG)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Max 5 MB");
      return;
    }
    setUploading(true);
    const ext = file.name.split(".").pop() ?? "png";
    const path = `${userId}/logo.${ext}`;

    const { error: upErr } = await supabase.storage
      .from("brand-kit")
      .upload(path, file, { upsert: true, contentType: file.type });

    if (upErr) {
      setUploading(false);
      toast.error("Upload failed");
      return;
    }

    const { data: signedData } = await supabase.storage
      .from("brand-kit").createSignedUrl(path, 60 * 60 * 24 * 365);

    const publicPath = `${userId}/logo.${ext}`;
    const { error: dbErr } = await supabase
      .from("profiles").update({ brand_logo_url: publicPath } as any).eq("id", userId);

    if (dbErr) {
      setUploading(false);
      toast.error("Save failed");
      return;
    }
    setUploading(false);
    const url = signedData?.signedUrl ?? null;
    setPreview(url);
    onSaved(publicPath);
    toast.success("Logo saved");
  };

  const remove = async () => {
    setRemoving(true);
    await supabase.storage.from("brand-kit").remove([`${userId}/logo.png`, `${userId}/logo.jpg`, `${userId}/logo.webp`, `${userId}/logo.svg`]);
    await supabase.from("profiles").update({ brand_logo_url: null } as any).eq("id", userId);
    setRemoving(false);
    setPreview(null);
    onSaved(null);
    toast.success("Logo removed");
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) upload(file);
  };

  return (
    <div>
      <div style={sectionLabel}>Brand logo</div>
      {preview ? (
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img
            src={preview}
            alt="Brand logo"
            style={{ maxHeight: 72, maxWidth: 180, objectFit: "contain", borderRadius: 8, border: `1.5px solid ${C.border}`, padding: 8, background: C.warmPaper }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              style={{ ...btnSm }}
            >
              {uploading ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Upload size={12} />}
              {uploading ? "Uploading…" : "Replace"}
            </button>
            <button
              onClick={remove}
              disabled={removing}
              style={{ ...btnSm, color: "#c0392b", borderColor: "#fecaca" }}
            >
              {removing ? <Loader2 size={12} /> : <Trash2 size={12} />}
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div
          onDrop={onDrop}
          onDragOver={(e) => e.preventDefault()}
          onClick={() => fileRef.current?.click()}
          style={{
            border: `2px dashed ${C.border}`, borderRadius: 12, padding: "28px 20px",
            textAlign: "center", cursor: "pointer", background: C.warmPaper,
            transition: "border-color 0.15s",
          }}
          onMouseEnter={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = C.coral)}
          onMouseLeave={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = C.border)}
        >
          {uploading ? (
            <Loader2 size={24} style={{ color: C.coral, margin: "0 auto 8px", display: "block", animation: "spin 1s linear infinite" }} />
          ) : (
            <Upload size={24} style={{ color: C.muted, margin: "0 auto 8px", display: "block" }} />
          )}
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
            {uploading ? "Uploading…" : "Drop your logo here, or click to choose"}
          </p>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.taupe, marginTop: 4 }}>
            PNG, JPG, WebP or SVG — max 5 MB
          </p>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }}
      />
    </div>
  );
}

// ─── ColorPaletteEditor ───────────────────────────────────────────────────────
function ColorPaletteEditor({
  userId, colors, websiteUrl, onSaved,
}: {
  userId: string; colors: string[]; websiteUrl: string | null;
  onSaved: (colors: string[]) => void;
}) {
  const [localColors, setLocalColors] = useState<string[]>(colors.length ? colors : []);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newHex, setNewHex] = useState("#");
  const [addingManual, setAddingManual] = useState(false);

  useEffect(() => { setLocalColors(colors.length ? colors : []); }, [colors]);

  const persist = async (next: string[]) => {
    setSaving(true);
    const { error } = await supabase
      .from("profiles").update({ brand_colors: next } as any).eq("id", userId);
    setSaving(false);
    if (error) { toast.error("Save failed"); return; }
    onSaved(next);
  };

  const addColor = async (hex: string) => {
    const clean = hex.trim().toUpperCase();
    if (!isValidHex(clean)) { toast.error("Enter a valid hex color, e.g. #FF6B5C"); return; }
    if (localColors.includes(clean)) { toast.error("Color already in palette"); return; }
    if (localColors.length >= 6) { toast.error("Max 6 colors"); return; }
    const next = [...localColors, clean];
    setLocalColors(next);
    setNewHex("#");
    setAddingManual(false);
    await persist(next);
  };

  const removeColor = async (i: number) => {
    const next = localColors.filter((_, j) => j !== i);
    setLocalColors(next);
    await persist(next);
  };

  const importFromWebsite = async () => {
    if (!websiteUrl) {
      toast.error("No website URL — add one above first");
      return;
    }
    setImporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("fetch-brand-assets", {
        body: { url: websiteUrl },
      });
      if (error || !data) throw new Error(error?.message ?? "No data");
      const fetched: string[] = Array.isArray(data.colors) ? data.colors.filter(isValidHex) : [];
      if (fetched.length === 0) {
        toast.error("No brand colors detected — add them manually below");
        setImporting(false);
        return;
      }
      const merged = [...new Set([...localColors, ...fetched])].slice(0, 6);
      setLocalColors(merged);
      await persist(merged);
      toast.success(`Imported ${fetched.length} color${fetched.length > 1 ? "s" : ""}`);
    } catch {
      toast.error("Failed to fetch website colors");
    }
    setImporting(false);
  };

  const swatchSize = 44;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div style={sectionLabel}>Brand colors</div>
        <div style={{ display: "flex", gap: 8 }}>
          {websiteUrl && (
            <button onClick={importFromWebsite} disabled={importing || saving} style={btnSm}>
              {importing
                ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                : <Globe size={12} />}
              {importing ? "Importing…" : "Import from website"}
            </button>
          )}
          {localColors.length < 6 && (
            <button onClick={() => setAddingManual(true)} disabled={saving} style={btnSm}>
              <Plus size={12} /> Add color
            </button>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        {localColors.map((color, i) => (
          <div key={i} style={{ position: "relative" }} className="color-swatch-wrapper">
            <div
              style={{
                width: swatchSize, height: swatchSize, borderRadius: 10,
                background: color, border: `2px solid rgba(0,0,0,0.08)`,
                boxShadow: "0 1px 4px rgba(0,0,0,0.10)", cursor: "default",
              }}
              title={color}
            />
            <button
              onClick={() => removeColor(i)}
              style={{
                position: "absolute", top: -6, right: -6, width: 18, height: 18,
                borderRadius: "50%", background: "#fff", border: `1.5px solid ${C.border}`,
                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                padding: 0, color: C.muted,
              }}
              title="Remove"
            >
              <X size={9} />
            </button>
            <div style={{ textAlign: "center", fontFamily: "'DM Sans',sans-serif", fontSize: 10, color: C.muted, marginTop: 4 }}>
              {color}
            </div>
          </div>
        ))}
        {localColors.length === 0 && !addingManual && (
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, fontStyle: "italic" }}>
            No colors set
          </span>
        )}
      </div>

      {addingManual && (
        <div style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center" }}>
          <input
            type="color"
            value={isValidHex(newHex) ? newHex : "#FF6B5C"}
            onChange={(e) => setNewHex(e.target.value.toUpperCase())}
            style={{ width: 44, height: 36, padding: 2, border: `1.5px solid ${C.border}`, borderRadius: 8, cursor: "pointer" }}
          />
          <input
            autoFocus
            value={newHex}
            onChange={(e) => setNewHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addColor(newHex);
              if (e.key === "Escape") { setAddingManual(false); setNewHex("#"); }
            }}
            placeholder="#FF6B5C"
            maxLength={7}
            style={{
              width: 110, fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink,
              border: `1.5px solid ${C.coral}`, borderRadius: 8, padding: "8px 12px", outline: "none",
            }}
          />
          <button onClick={() => addColor(newHex)} style={{ ...btnSm, background: C.coral, color: "#fff", border: "none" }}>
            <Check size={12} /> Add
          </button>
          <button onClick={() => { setAddingManual(false); setNewHex("#"); }} style={btnSm}>
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

// ─── WebsiteAutoImport ────────────────────────────────────────────────────────
function WebsiteImportBanner({
  websiteUrl, onLogoImported, onColorsImported,
}: {
  websiteUrl: string | null;
  // signedUrl is passed directly when logo was uploaded server-side
  onLogoImported: (storagePath: string, signedUrl: string) => void;
  onColorsImported: (colors: string[]) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState(websiteUrl ?? "");
  const [editing, setEditing] = useState(!websiteUrl);

  const doImport = async () => {
    const target = url.trim();
    if (!target) return;
    setLoading(true);
    try {
      // Edge function does everything server-side: scrapes HTML+CSS,
      // downloads logo, uploads to brand-kit bucket, saves to profiles.
      const { data, error } = await supabase.functions.invoke("fetch-brand-assets", {
        body: { url: target },
      });
      if (error) throw new Error(error.message);

      const colors: string[] = (Array.isArray(data?.colors) ? data.colors : []).filter(isValidHex);
      const signedUrl: string | null = data?.logoSignedUrl ?? null;
      const storagePath: string | null = data?.storagePath ?? null;

      if (storagePath && signedUrl) onLogoImported(storagePath, signedUrl);
      if (colors.length) onColorsImported(colors);

      setEditing(false);
      const parts: string[] = [];
      if (storagePath) parts.push("logo");
      if (colors.length) parts.push(`${colors.length} color${colors.length !== 1 ? "s" : ""}`);
      toast.success(parts.length ? `Imported ${parts.join(" and ")}` : "Website scanned — no assets found");
    } catch (e: any) {
      toast.error("Could not import brand assets", { description: e?.message });
    }
    setLoading(false);
  };

  if (!editing) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20, padding: "12px 16px", background: C.warmPaper, borderRadius: 10, border: `1px solid ${C.border}` }}>
        <Globe size={14} style={{ color: C.muted, flexShrink: 0 }} />
        <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, flex: 1 }}>
          {url}
        </span>
        <button onClick={() => setEditing(true)} style={{ ...btnSm, fontSize: 11 }}>
          <RefreshCw size={11} /> Re-import
        </button>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 20, padding: "16px", background: C.warmPaper, borderRadius: 12, border: `1px solid ${C.border}` }}>
      <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 600, color: C.ink, marginBottom: 10 }}>
        Import logo and colors from your website
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") doImport(); }}
          placeholder="https://yourbusiness.com"
          style={{
            flex: 1, fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink,
            border: `1.5px solid ${C.coral}`, borderRadius: 8, padding: "8px 12px", outline: "none",
          }}
        />
        <button
          onClick={doImport}
          disabled={loading || !url.trim()}
          style={{ ...btnSm, background: C.coral, color: "#fff", border: "none" }}
        >
          {loading
            ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
            : <Globe size={12} />}
          {loading ? "Importing…" : "Import"}
        </button>
        {websiteUrl && (
          <button onClick={() => setEditing(false)} style={btnSm}>
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

// ─── TagListCard ─────────────────────────────────────────────────────────────
// Reusable add/remove tag list saved to any strategy text[] column.
function TagListCard({
  label, hint, tags, fieldName, strategyId, onSaved,
}: {
  label: string; hint?: string; tags: string[]; fieldName: string;
  strategyId: string; onSaved: (field: string, val: any) => void;
}) {
  const [localTags, setLocalTags] = useState(tags);
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { setLocalTags(tags); }, [tags]);

  const saveToDb = async (next: string[]) => {
    setSaving(true);
    const { error } = await supabase
      .from("strategies").update({ [fieldName]: next } as any).eq("id", strategyId);
    setSaving(false);
    if (error) { toast.error("Save failed"); return; }
    onSaved(fieldName, next);
    toast.success("Saved");
  };

  const remove = async (i: number) => {
    const next = localTags.filter((_, j) => j !== i);
    setLocalTags(next);
    await saveToDb(next);
  };

  const add = async () => {
    if (!newTag.trim()) return;
    const next = [...localTags, newTag.trim()];
    setLocalTags(next);
    setNewTag("");
    setAdding(false);
    await saveToDb(next);
  };

  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: hint ? 6 : 14 }}>
        <div style={sectionLabel}>{label}</div>
        <button onClick={() => setAdding(true)} style={{ ...btnSm, opacity: saving ? 0.5 : 1 }}>
          <Plus size={12} /> Add
        </button>
      </div>
      {hint && (
        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, marginBottom: 14, marginTop: 0 }}>{hint}</p>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: adding ? 12 : 0 }}>
        {localTags.map((tag, i) => (
          <span key={tag} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: C.warmPaper, border: `1.5px solid ${C.border}`, borderRadius: 20, padding: "4px 12px", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink }}>
            {tag}
            <button onClick={() => remove(i)} style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, display: "flex", alignItems: "center", padding: 0 }}>
              <X size={11} />
            </button>
          </span>
        ))}
        {localTags.length === 0 && !adding && (
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, fontStyle: "italic" }}>None set</span>
        )}
      </div>
      {adding && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input
            autoFocus
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }}
            placeholder="Enter item…"
            style={{ flex: 1, fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, border: `1.5px solid ${C.coral}`, borderRadius: 8, padding: "8px 12px", outline: "none" }}
          />
          <button onClick={add} style={{ ...btnSm, background: C.coral, color: "#fff", border: "none" }}>
            <Check size={12} /> Add
          </button>
          <button onClick={() => setAdding(false)} style={btnSm}><X size={12} /></button>
        </div>
      )}
    </div>
  );
}

// ─── ArchetypeSelector ────────────────────────────────────────────────────────
const ARCHETYPES = [
  { key: "Creator",    emoji: "🎨", desc: "Innovative, expressive, builds something lasting" },
  { key: "Sage",       emoji: "🦉", desc: "Knowledge, expertise, trusted authority" },
  { key: "Hero",       emoji: "⚡", desc: "Courageous, results-driven, overcomes challenges" },
  { key: "Caregiver",  emoji: "🤝", desc: "Nurturing, service-focused, puts others first" },
  { key: "Explorer",   emoji: "🧭", desc: "Freedom, discovery, authentic adventure" },
  { key: "Ruler",      emoji: "👑", desc: "Authority, leadership, premium positioning" },
  { key: "Jester",     emoji: "😄", desc: "Fun, playful, disruptive humour" },
  { key: "Everyman",   emoji: "🙌", desc: "Relatable, community-first, belonging" },
  { key: "Lover",      emoji: "💛", desc: "Passion, intimacy, beauty, connection" },
  { key: "Outlaw",     emoji: "🔥", desc: "Rebellious, disruptive, challenges the status quo" },
  { key: "Magician",   emoji: "✨", desc: "Transformative, visionary, makes the impossible possible" },
  { key: "Innocent",   emoji: "🌿", desc: "Optimistic, honest, wholesome simplicity" },
];

function ArchetypeSelector({
  strategyId, currentArchetype, onSaved,
}: {
  strategyId: string; currentArchetype: string | null; onSaved: (field: string, val: any) => void;
}) {
  const [selected, setSelected] = useState<string | null>(currentArchetype);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setSelected(currentArchetype); }, [currentArchetype]);

  const pick = async (key: string) => {
    if (saving) return;
    const next = selected === key ? null : key;
    setSelected(next);
    setSaving(true);
    const ef = await supabase.from("strategies").select("enhanced_foundation").eq("id", strategyId).maybeSingle();
    const existing = (ef.data?.enhanced_foundation as any) ?? {};
    const patch = { enhanced_foundation: { ...existing, founderArchetype: next } };
    const { error } = await supabase.from("strategies").update(patch as any).eq("id", strategyId);
    setSaving(false);
    if (error) { toast.error("Save failed"); return; }
    onSaved("enhanced_foundation", patch.enhanced_foundation);
    toast.success(next ? `Archetype set to ${next}` : "Archetype cleared");
  };

  return (
    <div style={card}>
      <div style={sectionLabel}>Brand archetype</div>
      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, marginBottom: 16, marginTop: 0 }}>
        Shapes tone and personality across all generated content. Pick the one that fits best.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
        {ARCHETYPES.map((a) => {
          const active = selected === a.key;
          return (
            <button
              key={a.key}
              onClick={() => pick(a.key)}
              disabled={saving}
              style={{
                borderRadius: 10, padding: "12px 10px", border: active ? `1.5px solid ${C.coral}` : `1.5px solid ${C.border}`,
                background: active ? "rgba(255,107,92,0.07)" : C.warmPaper,
                cursor: "pointer", textAlign: "left" as const, transition: "border 150ms, background 150ms",
              }}
            >
              <div style={{ fontSize: 20, marginBottom: 6 }}>{a.emoji}</div>
              <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700, color: active ? C.coral : C.ink, marginBottom: 4 }}>
                {a.key}
              </div>
              <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, lineHeight: 1.4 }}>
                {a.desc}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── AvoidPhrasesCard ─────────────────────────────────────────────────────────
function AvoidPhrasesCard({
  phrases, strategyId, onSaved,
}: {
  phrases: string[]; strategyId: string; onSaved: (field: string, val: any) => void;
}) {
  const [localPhrases, setLocalPhrases] = useState(phrases);
  const [adding, setAdding] = useState(false);
  const [newPhrase, setNewPhrase] = useState("");
  const [saving, setSaving] = useState(false);

  const saveToDb = async (next: string[]) => {
    setSaving(true);
    const { error } = await supabase
      .from("strategies").update({ avoid_phrases: next } as any).eq("id", strategyId);
    setSaving(false);
    if (error) { toast.error("Save failed"); return; }
    onSaved("avoid_phrases", next);
    toast.success("Saved");
  };

  const remove = async (i: number) => {
    const next = localPhrases.filter((_, j) => j !== i);
    setLocalPhrases(next);
    await saveToDb(next);
  };

  const add = async () => {
    if (!newPhrase.trim()) return;
    const next = [...localPhrases, newPhrase.trim()];
    setLocalPhrases(next);
    setNewPhrase("");
    setAdding(false);
    await saveToDb(next);
  };

  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div style={sectionLabel}>Avoid phrases</div>
        <button onClick={() => setAdding(true)} style={{ ...btnSm, opacity: saving ? 0.5 : 1 }}>
          <Plus size={12} /> Add phrase
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: adding ? 12 : 0 }}>
        {localPhrases.map((phrase, i) => (
          <span key={phrase} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: C.warmPaper, border: `1.5px solid ${C.border}`, borderRadius: 20, padding: "4px 12px", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink }}>
            {phrase}
            <button onClick={() => remove(i)} style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, display: "flex", alignItems: "center", padding: 0 }}>
              <X size={11} />
            </button>
          </span>
        ))}
        {localPhrases.length === 0 && !adding && (
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, fontStyle: "italic" }}>None set</span>
        )}
      </div>
      {adding && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input
            autoFocus
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }}
            placeholder="Enter phrase…"
            style={{ flex: 1, fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, border: `1.5px solid ${C.coral}`, borderRadius: 8, padding: "8px 12px", outline: "none" }}
          />
          <button onClick={add} style={{ ...btnSm, background: C.coral, color: "#fff", border: "none" }}>
            <Check size={12} /> Add
          </button>
          <button onClick={() => setAdding(false)} style={btnSm}><X size={12} /></button>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function BrandHub() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  // Signed URL for the stored logo path — resolved once on load
  const [logoSignedUrl, setLogoSignedUrl] = useState<string | null>(null);

  const resolveLogoUrl = useCallback(async (path: string | null) => {
    if (!path) { setLogoSignedUrl(null); return; }
    const { data } = await supabase.storage
      .from("brand-kit").createSignedUrl(path, 60 * 60 * 24);
    setLogoSignedUrl(data?.signedUrl ?? null);
  }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    const stratQ = supabase.from("strategies").select("*");
    const [stratRes, profRes, connRes] = await Promise.all([
      (brandId ? stratQ.eq("brand_id", brandId) : stratQ.eq("user_id", user.id)).maybeSingle(),
      supabase.from("profiles")
        .select("id,full_name,business_name,business_type,onboarding_business_type,location,website_url,brand_logo_url,brand_colors")
        .eq("id", user.id).maybeSingle(),
      supabase.from("social_connections")
        .select("platform,profile_name,connection_type,expires_at")
        .eq("user_id", user.id),
    ]);
    setStrategy(stratRes.data as Strategy | null);
    const p = profRes.data as Profile | null;
    setProfile(p);
    setConnections((connRes.data ?? []) as Connection[]);
    await resolveLogoUrl(p?.brand_logo_url ?? null);
  }, [user, brandId, resolveLogoUrl]);

  useEffect(() => {
    if (!user) return;
    setStrategy(null); setProfile(null); setConnections([]);
    setLoading(true);
    let cancelled = false;
    loadData().finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [user, loadData]);

  const handleStrategySaved = (field: string, val: any) =>
    setStrategy((s) => s ? { ...s, [field]: val } : s);

  const handleLogoSaved = async (path: string | null) => {
    setProfile((p) => p ? { ...p, brand_logo_url: path } : p);
    await resolveLogoUrl(path);
  };

  const handleColorsSaved = (colors: string[]) =>
    setProfile((p) => p ? { ...p, brand_colors: colors } : p);

  // Called by WebsiteImportBanner — signedUrl is already resolved server-side,
  // so we set the preview immediately without an extra round trip.
  const handleWebsiteLogoImported = (storagePath: string, signedUrl: string) => {
    setProfile((p) => p ? { ...p, brand_logo_url: storagePath } : p);
    setLogoSignedUrl(signedUrl);
  };

  const handleWebsiteColorsImported = (colors: string[]) =>
    setProfile((p) => p ? { ...p, brand_colors: colors } : p);

  if (loading) {
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
        <div style={{ ...card, height: 80, background: C.border, opacity: 0.4 }} />
        <div style={{ ...card, height: 80, background: C.border, opacity: 0.4 }} />
        <div style={{ ...card, height: 80, background: C.border, opacity: 0.4 }} />
      </div>
    );
  }

  if (!strategy) {
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 18, color: C.ink, marginBottom: 24 }}>
          No strategy yet. Complete Discovery first.
        </p>
        <button
          onClick={() => navigate("/app/discovery")}
          style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 10, padding: "12px 24px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
        >
          Begin Discovery
        </button>
      </div>
    );
  }

  const pillars = normalisePillars(strategy.content_pillars);
  const ef = (strategy.enhanced_foundation || {}) as any;
  const efAvoid: string[] = Array.isArray(ef.voiceGuidelines?.vocabulary?.avoid)
    ? ef.voiceGuidelines.vocabulary.avoid.filter((a: any) => typeof a === "string")
    : [];
  const avoidPhrases = normaliseToStringArray(strategy.avoid_phrases).length > 0
    ? normaliseToStringArray(strategy.avoid_phrases)
    : efAvoid;
  const doSayPhrases = normaliseToStringArray(strategy.do_say_phrases);
  const vgAttrs = Array.isArray(ef.voiceGuidelines?.attributes)
    ? ef.voiceGuidelines.attributes.map((a: any) => typeof a === "string" ? a : (a?.trait || a?.name || "")).filter(Boolean).join(", ")
    : "";
  const brandVoice = strategy.brand_voice || strategy.tone_guidelines || vgAttrs
    || (Array.isArray(strategy.voice_attributes)
      ? strategy.voice_attributes.map((a: any) => typeof a === "string" ? a : (a?.trait || a?.name || "")).filter(Boolean).join(", ")
      : "") || "";
  // social_proof_items — editable list; fall back to ef.socialProof string split if column empty
  const socialProofItems: string[] = normaliseToStringArray(strategy.social_proof_items).length > 0
    ? normaliseToStringArray(strategy.social_proof_items)
    : normaliseToStringArray(strategy.social_proof ?? ef.socialProof);

  // All distinct channel rows — one entry per (platform + connection_type) pair.
  // LinkedIn can appear twice: personal + company page.
  type ChannelRow = {
    platform: string;
    label: string;
    conn: Connection | null;
  };

  const channelRows: ChannelRow[] = (() => {
    const rows: ChannelRow[] = [];
    const platformDefs: Array<{ platform: string; label: string }> = [
      { platform: "linkedin", label: "💼 LinkedIn" },
      { platform: "instagram", label: "📸 Instagram" },
      { platform: "facebook", label: "📘 Facebook" },
      { platform: "x", label: "🐦 X (Twitter)" },
    ];
    for (const def of platformDefs) {
      const conns = connections.filter((c) => c.platform === def.platform);
      if (conns.length === 0) {
        rows.push({ platform: def.platform, label: def.label, conn: null });
      } else {
        // Personal connection
        const personal = conns.find((c) => (c.connection_type ?? "personal") === "personal");
        if (personal) rows.push({ platform: def.platform, label: def.label, conn: personal });
        // Company page (LinkedIn only)
        const company = conns.find((c) => c.connection_type === "company");
        if (company) rows.push({
          platform: def.platform,
          label: def.platform === "linkedin" ? "💼 LinkedIn Page" : def.label,
          conn: company,
        });
        // If neither type matched (legacy rows), show first
        if (!personal && !company && conns[0]) {
          rows.push({ platform: def.platform, label: def.label, conn: conns[0] });
        }
      }
    }
    return rows;
  })();
  const BIZ_TYPE_LABEL: Record<string, string> = { E: "Expertise / Service", G: "Products / Goods", R: "Retail / Physical" };
  const businessDetails = [
    { label: "Business type", value: BIZ_TYPE_LABEL[profile?.onboarding_business_type ?? ""] || profile?.business_type || strategy.business_type || strategy.industry || "—" },
    { label: "Primary goal", value: strategy.primary_goal || strategy.business_goal || "—" },
    { label: "Customer type", value: strategy.target_audience || strategy.ideal_client ? String(strategy.target_audience || strategy.ideal_client).slice(0, 60) : "—" },
    { label: "Geography", value: profile?.location || strategy.location || strategy.geography || "Not set" },
  ];
  const brandColors: string[] = Array.isArray(profile?.brand_colors)
    ? (profile.brand_colors as unknown as string[]).filter(isValidHex)
    : [];

  return (
    <>
      {/* spin animation for loaders */}
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>

      <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <h1 style={h1Style}>Brand Hub</h1>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, marginBottom: 32 }}>
            Everything MOXIEMO writes for you comes from here. Keep it current.
          </p>

          {/* Logo + Colors card */}
          <div style={card}>
            <WebsiteImportBanner
              websiteUrl={profile?.website_url ?? null}
              onLogoImported={handleWebsiteLogoImported}
              onColorsImported={handleWebsiteColorsImported}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 32 }}>
              <LogoUploader
                userId={user!.id}
                currentUrl={logoSignedUrl}
                onSaved={handleLogoSaved}
              />
              <ColorPaletteEditor
                userId={user!.id}
                colors={brandColors}
                websiteUrl={profile?.website_url ?? null}
                onSaved={handleColorsSaved}
              />
            </div>
          </div>

          {/* Positioning */}
          <EditableBlock
            label="Positioning statement"
            value={String(strategy.positioning_statement ?? "")}
            fieldName="positioning_statement"
            strategyId={strategy.id}
            onSaved={handleStrategySaved}
          />

          {/* Voice */}
          <EditableBlock
            label="Brand voice"
            value={String(brandVoice)}
            fieldName="brand_voice"
            strategyId={strategy.id}
            onSaved={handleStrategySaved}
          />

          {/* Ideal client + Transformation — 2 col */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 0 }}>
            <EditableBlock
              label="Ideal client"
              value={String(strategy.ideal_client ?? "")}
              fieldName="ideal_client"
              strategyId={strategy.id}
              onSaved={handleStrategySaved}
            />
            <EditableBlock
              label="Transformation promise"
              value={String(strategy.transformation ?? "")}
              fieldName="transformation"
              strategyId={strategy.id}
              onSaved={handleStrategySaved}
            />
          </div>

          {/* Success definition */}
          <EditableBlock
            label="Success definition"
            value={String(strategy.success_definition ?? "")}
            fieldName="success_definition"
            strategyId={strategy.id}
            onSaved={handleStrategySaved}
          />

          {/* Brand archetype */}
          <ArchetypeSelector
            strategyId={strategy.id}
            currentArchetype={ef.founderArchetype ?? null}
            onSaved={handleStrategySaved}
          />

          {/* Content pillars */}
          <div style={card}>
            <div style={sectionLabel}>Content pillars</div>
            {pillars.length === 0 ? (
              <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, fontStyle: "italic" }}>No pillars defined yet.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
                {pillars.map((pillar, i) => (
                  <div
                    key={pillar.name || i}
                    style={{
                      borderRadius: 12, padding: "16px 14px",
                      background: i === 0 ? "rgba(255,107,92,0.06)" : C.warmPaper,
                      border: i === 0 ? "1.5px solid rgba(255,107,92,0.25)" : `1.5px solid ${C.border}`,
                    }}
                  >
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: i === 0 ? C.coral : C.muted, marginBottom: 6 }}>
                      {i === 0 ? "Primary" : `Pillar ${i + 1}`}
                    </div>
                    <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 700, color: C.ink, margin: 0 }}>
                      {pillar.name}
                    </p>
                    {pillar.description && (
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, marginTop: 6, marginBottom: 0, lineHeight: 1.5 }}>
                        {pillar.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Two-column: business details + channel setup */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <div style={card}>
              <div style={sectionLabel}>Business details</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <tbody>
                  {businessDetails.map((row, i) => (
                    <tr key={row.label} style={{ borderBottom: i < businessDetails.length - 1 ? `1px solid ${C.border}` : "none" }}>
                      <td style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700, color: C.muted, padding: "10px 0", paddingRight: 16, whiteSpace: "nowrap" as const, verticalAlign: "top" as const }}>
                        {row.label}
                      </td>
                      <td style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, padding: "10px 0", verticalAlign: "top" as const }}>
                        {row.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={card}>
              <div style={sectionLabel}>Channel setup</div>
              {channelRows.map((row, i) => (
                <div
                  key={`${row.platform}-${row.conn?.connection_type ?? "none"}-${i}`}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "10px 0",
                    borderBottom: i < channelRows.length - 1 ? `1px solid ${C.border}` : "none",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 600, color: C.ink }}>
                      {row.label}
                    </span>
                    {row.conn?.profile_name && (
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, marginLeft: 8 }}>
                        {row.conn.profile_name}
                      </span>
                    )}
                    {row.conn?.connection_type === "company" && row.conn?.profile_name && (
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 10, color: C.coral, marginLeft: 6, background: "rgba(255,107,92,0.1)", borderRadius: 10, padding: "1px 7px" }}>
                        Page
                      </span>
                    )}
                  </div>
                  {row.conn ? (
                    <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700, color: C.sage, flexShrink: 0 }}>
                      Live ✓
                    </span>
                  ) : (
                    <button onClick={() => navigate("/app/settings")} style={{ ...btnSm, fontSize: 11, flexShrink: 0 }}>
                      Connect
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Do-say + Avoid-phrases — 2 col */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 0 }}>
            <TagListCard
              label="Say this"
              hint="Words, phrases, and tones MOXIEMO should lean into."
              tags={doSayPhrases}
              fieldName="do_say_phrases"
              strategyId={strategy.id}
              onSaved={handleStrategySaved}
            />
            <AvoidPhrasesCard
              phrases={avoidPhrases}
              strategyId={strategy.id}
              onSaved={handleStrategySaved}
            />
          </div>

          {/* Social proof */}
          <TagListCard
            label="Social proof"
            hint="Testimonial lines, stats, or proof points. MOXIEMO pulls these into posts and campaigns."
            tags={socialProofItems}
            fieldName="social_proof_items"
            strategyId={strategy.id}
            onSaved={handleStrategySaved}
          />
        </div>
      </div>
    </>
  );
}
