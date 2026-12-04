import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Mic, MessageSquare, Volume2, Ban } from "lucide-react";
import { useStrategyEditor } from "@/hooks/useStrategyEditor";

export function VoiceTab() {
  const { strategy } = useStrategyEditor();
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const vg = ef.voiceGuidelines || {};
  const attrs: string[] = (Array.isArray(strategy?.voice_attributes)
    ? strategy.voice_attributes
    : typeof strategy?.voice_attributes === "string"
    ? [strategy.voice_attributes]
    : []
  ).map((a: any) => typeof a === "string" ? a : (a?.trait || a?.name || a?.label || String(a || ""))).filter(Boolean);

  const toneByPlatform: Record<string, string> = vg.toneByPlatform || {};
  const vocabulary: string[] = Array.isArray(vg.vocabulary?.use)
    ? vg.vocabulary.use
    : Array.isArray(vg.vocabulary)
    ? vg.vocabulary
    : [];
  const sentenceStructure: string = typeof vg.sentenceStructure === "string"
    ? vg.sentenceStructure
    : Array.isArray(vg.sentenceStructure?.rules)
    ? vg.sentenceStructure.rules.join(" ")
    : typeof vg.sentenceStructure === "object" && vg.sentenceStructure !== null
    ? (vg.sentenceStructure.example || vg.sentenceStructure.rule || "")
    : "";
  const avoidPhrases: string[] = Array.isArray(strategy?.avoid_phrases)
    ? strategy.avoid_phrases
    : typeof strategy?.avoid_phrases === "string" && strategy.avoid_phrases
    ? [strategy.avoid_phrases]
    : [];

  const hasData = attrs.length > 0 || sentenceStructure || vocabulary.length > 0 || Object.keys(toneByPlatform).length > 0;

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
      {attrs.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Mic className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Voice Attributes</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {attrs.map((a, i) => (
              <Badge key={i} variant="secondary" className="text-xs">{a}</Badge>
            ))}
          </div>
        </Card>
      )}

      {sentenceStructure && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Sentence Structure</h3>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">{sentenceStructure}</p>
        </Card>
      )}

      {vocabulary.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Volume2 className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Vocabulary</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {vocabulary.map((v, i) => (
              <Badge key={i} variant="outline" className="text-xs">{v}</Badge>
            ))}
          </div>
        </Card>
      )}

      {Object.keys(toneByPlatform).length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Volume2 className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Tone by Platform</h3>
          </div>
          <div className="space-y-3">
            {Object.entries(toneByPlatform).map(([platform, tone]) => (
              <div key={platform} className="flex gap-3">
                <span className="text-xs font-medium text-foreground capitalize w-24 shrink-0 pt-0.5">{platform}</span>
                <span className="text-xs text-muted-foreground leading-relaxed">{String(tone)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {avoidPhrases.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <Ban className="h-4 w-4 text-destructive" />
            <h3 className="font-semibold text-sm">Phrases to Avoid</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {avoidPhrases.map((p, i) => (
              <Badge key={i} variant="destructive" className="text-xs opacity-80">{p}</Badge>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
