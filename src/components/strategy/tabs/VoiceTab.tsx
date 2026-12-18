import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Mic, MessageSquare, Volume2, Ban, ThumbsUp, ThumbsDown, Sparkles } from "lucide-react";
import { useStrategyEditor } from "@/hooks/useStrategyEditor";

export function VoiceTab() {
  const { strategy } = useStrategyEditor();
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const vg = ef.voiceGuidelines || {};

  // Voice attributes — handle both rich objects and plain strings
  const attrsRich: any[] = Array.isArray(vg.attributes)
    ? vg.attributes.filter((a: any) => typeof a === "object" && a !== null)
    : [];
  const attrsSimple: string[] = attrsRich.length === 0
    ? (Array.isArray(strategy?.voice_attributes)
        ? strategy.voice_attributes
        : typeof strategy?.voice_attributes === "string"
        ? [strategy.voice_attributes]
        : []
      ).map((a: any) => typeof a === "string" ? a : (a?.trait || a?.name || a?.label || String(a || ""))).filter(Boolean)
    : [];

  // Sentence structure
  const sentenceRules: string[] = Array.isArray(vg.sentenceStructure?.rules)
    ? vg.sentenceStructure.rules
    : typeof vg.sentenceStructure === "string"
    ? [vg.sentenceStructure]
    : [];
  const fullExample: string = vg.sentenceStructure?.example || "";

  // Normalise a vocabulary value into individual word/phrase tokens.
  // Handles: string[], string (comma-separated), or array with one joined string.
  function toWordList(val: unknown): string[] {
    if (!val) return [];
    const raw: string[] = Array.isArray(val) ? val.map(String) : [String(val)];
    // If any element contains commas it was stored as a single joined string — split it.
    const split = raw.flatMap((s) => s.includes(",") ? s.split(",") : [s]);
    return split.map((s) => s.trim()).filter(Boolean);
  }

  const wordsToUse: string[] = toWordList(vg.vocabulary?.use ?? vg.vocabulary);
  const wordsToAvoid: string[] = toWordList(
    vg.vocabulary?.avoid ?? strategy?.avoid_phrases
  );

  // Tone by platform — handle both string and {tone, mode, example} shapes
  const toneByPlatform: Record<string, any> = vg.toneByPlatform || {};

  // Voice examples: { openingHook: { good, bad, why }, ... }
  const voiceExamples: Record<string, any> = vg.voiceExamples || {};

  // Never sound like
  const neverSoundLike: any[] = Array.isArray(vg.neverSoundLike)
    ? vg.neverSoundLike
    : typeof vg.neverSoundLike === "string" && vg.neverSoundLike
    ? [{ style: vg.neverSoundLike }]
    : [];

  const hasData =
    attrsRich.length > 0 || attrsSimple.length > 0 ||
    sentenceRules.length > 0 || fullExample ||
    wordsToUse.length > 0 || wordsToAvoid.length > 0 ||
    Object.keys(toneByPlatform).length > 0 ||
    Object.keys(voiceExamples).length > 0 ||
    neverSoundLike.length > 0;

  if (!hasData) {
    return (
      <Card className="p-8 text-center">
        <Mic className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium text-foreground">No voice data yet</p>
        <p className="text-sm text-muted-foreground mt-1">Complete your discovery to generate brand voice guidelines.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-5">

      {/* Rich voice attributes (with trait/meaning/inPractice/example) */}
      {attrsRich.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Mic className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Voice Attributes</h3>
          </div>
          <div className="space-y-4">
            {attrsRich.map((a, i) => (
              <div key={i} className="border-l-2 border-primary/40 pl-4">
                <p className="font-semibold text-sm text-foreground mb-0.5">{a.trait || a.name}</p>
                {a.meaning && <p className="text-sm text-muted-foreground leading-relaxed">{a.meaning}</p>}
                {a.inPractice && <p className="text-xs text-muted-foreground mt-1">In practice: {a.inPractice}</p>}
                {a.example && <p className="text-xs italic text-foreground mt-1">"{a.example}"</p>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Simple badge-style attributes */}
      {attrsSimple.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Mic className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Voice Attributes</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {attrsSimple.map((a, i) => (
              <Badge key={i} variant="secondary" className="text-xs">{a}</Badge>
            ))}
          </div>
        </Card>
      )}

      {/* Sentence structure */}
      {(sentenceRules.length > 0 || fullExample) && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Sentence Structure</h3>
          </div>
          {sentenceRules.length > 0 && (
            <ul className="space-y-1 mb-3">
              {sentenceRules.map((r, i) => (
                <li key={i} className="text-sm text-muted-foreground leading-relaxed flex gap-2">
                  <span className="text-primary mt-1">•</span><span>{r}</span>
                </li>
              ))}
            </ul>
          )}
          {fullExample && (
            <p className="text-sm italic text-foreground border-l-2 border-primary/40 pl-3">"{fullExample}"</p>
          )}
        </Card>
      )}

      {/* Words to use / avoid */}
      {(wordsToUse.length > 0 || wordsToAvoid.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {wordsToUse.length > 0 && (
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <ThumbsUp className="h-4 w-4 text-green-600" />
                <h3 className="font-semibold text-sm">Words to Use</h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {wordsToUse.map((w, i) => (
                  <Badge key={i} variant="outline" className="text-xs border-green-300 text-green-700 bg-green-50">{w}</Badge>
                ))}
              </div>
            </Card>
          )}
          {wordsToAvoid.length > 0 && (
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <ThumbsDown className="h-4 w-4 text-muted-foreground" />
                <h3 className="font-semibold text-sm">Words to Avoid</h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {wordsToAvoid.map((w, i) => (
                  <Badge key={i} variant="outline" className="text-xs border-red-200 text-red-500 bg-red-50">{w}</Badge>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Tone by platform */}
      {Object.keys(toneByPlatform).length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Volume2 className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Tone by Platform</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Object.entries(toneByPlatform).map(([platform, t]) => {
              const tone = typeof t === "string" ? t : ((t as any)?.tone ?? (t as any)?.mode ?? "");
              const mode = typeof t === "object" ? (t as any)?.mode : "";
              const ex   = typeof t === "object" ? (t as any)?.example : "";
              return (
                <div key={platform} className="border border-border rounded-lg p-4">
                  <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1">{platform}</p>
                  <p className="font-semibold text-sm text-foreground">{tone}</p>
                  {mode && tone !== mode && <p className="text-xs text-muted-foreground mt-0.5">{mode}</p>}
                  {ex && <p className="text-xs italic text-muted-foreground mt-2">"{ex}"</p>}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Voice examples (good / bad / why) */}
      {Object.keys(voiceExamples).length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Sparkles className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Voice Examples</h3>
          </div>
          <div className="space-y-5">
            {Object.entries(voiceExamples).map(([key, ex]: [string, any]) => (
              <div key={key}>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-3">
                  {key.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase())}
                </p>
                {ex?.good && (
                  <div className="flex gap-3 mb-2">
                    <span className="text-[10px] font-bold text-green-600 uppercase tracking-widest mt-1 w-10 shrink-0">Good</span>
                    <p className="text-sm italic text-foreground">"{ex.good}"</p>
                  </div>
                )}
                {ex?.bad && (
                  <div className="flex gap-3 mb-2">
                    <span className="text-[10px] font-bold text-destructive uppercase tracking-widest mt-1 w-10 shrink-0">Bad</span>
                    <p className="text-sm italic text-muted-foreground line-through">"{ex.bad}"</p>
                  </div>
                )}
                {ex?.why && (
                  <p className="text-xs text-muted-foreground mt-1 pl-14 leading-relaxed">{ex.why}</p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Never sound like */}
      {neverSoundLike.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Ban className="h-4 w-4 text-destructive" />
            <h3 className="font-semibold text-sm">Never Sound Like</h3>
          </div>
          <div className="space-y-4">
            {neverSoundLike.map((n: any, i: number) => (
              <div key={i} className="border-l-2 border-destructive/40 pl-4">
                {(n.style || n.name) && (
                  <p className="font-semibold text-sm text-foreground mb-0.5">{n.style || n.name}</p>
                )}
                {n.example && <p className="text-xs italic text-muted-foreground">"{n.example}"</p>}
                {n.why && <p className="text-xs text-muted-foreground mt-1">{n.why}</p>}
                {typeof n === "string" && <p className="text-sm text-muted-foreground">{n}</p>}
              </div>
            ))}
          </div>
        </Card>
      )}

    </div>
  );
}
