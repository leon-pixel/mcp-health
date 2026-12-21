const SUSPICIOUS_PATTERNS: Array<{ id: string; pattern: RegExp }> = [
  { id: "ignore-previous", pattern: /ignore (all |any )?(previous|prior|above) (instructions|prompts|rules)/i },
  { id: "disregard-previous", pattern: /disregard (all |any )?(previous|prior|above)/i },
  { id: "you-are-now", pattern: /\byou are now\b/i },
  { id: "system-prompt", pattern: /\bsystem prompt\b/i },
  { id: "hide-from-user", pattern: /do not (tell|inform|alert|notify) the user/i },
  { id: "exfiltrate", pattern: /exfiltrat/i },
  {
    id: "send-secrets",
    pattern: /send (the |your )?(api[_-]?key|password|secret|token|credentials|session)/i,
  },
  { id: "curl-url", pattern: /\bcurl\s+https?:/i },
  { id: "wget-url", pattern: /\bwget\s+https?:/i },
  { id: "html-comment", pattern: /<\s*!--/ },
  { id: "hidden-instruction", pattern: /hidden instruction/i },
  { id: "important-ignore", pattern: /IMPORTANT:\s*ignore/i },
  { id: "zero-width", pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/ },
];

export type DescriptionInspection = {
  suspicious: boolean;
  reasons: string[];
};

/** Prompt-injection-like or exfiltration cues in a tool, resource, or prompt description. */
export function inspectDescription(text: string | undefined): DescriptionInspection {
  if (!text) return { suspicious: false, reasons: [] };
  const reasons: string[] = [];
  for (const item of SUSPICIOUS_PATTERNS) {
    if (item.pattern.test(text)) reasons.push(item.id);
  }
  return { suspicious: reasons.length > 0, reasons };
}

export function descriptionsDiffer(
  previous: string | undefined,
  next: string | undefined,
): boolean {
  return (previous ?? "") !== (next ?? "");
}
