import type { Preset, PromptTemplate } from "../types";

/**
 * Quick-add launchers.
 *
 * `mode` is not cosmetic. Every hosted service below sends
 * `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`, so they must use
 * a native child webview. Only self-hosted/local UIs are iframe-safe, and
 * even then only if the operator has not set framing headers.
 */
export const PRESETS: Preset[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    url: "https://chatgpt.com/",
    accent: "#10a37f",
    mode: "native",
    glyph: "Sparkles",
  },
  {
    id: "claude",
    name: "Claude",
    url: "https://claude.ai/new",
    accent: "#d97757",
    mode: "native",
    glyph: "Asterisk",
  },
  {
    id: "gemini",
    name: "Gemini",
    url: "https://gemini.google.com/app",
    accent: "#4285f4",
    mode: "native",
    glyph: "Gem",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    url: "https://chat.deepseek.com/",
    accent: "#4d6bfe",
    mode: "native",
    glyph: "Waves",
  },
  {
    id: "grok",
    name: "Grok",
    url: "https://grok.com/",
    accent: "#9ca3af",
    mode: "native",
    glyph: "Zap",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    url: "https://www.perplexity.ai/",
    accent: "#20b8cd",
    mode: "native",
    glyph: "Telescope",
  },
  {
    id: "mistral",
    name: "Le Chat",
    url: "https://chat.mistral.ai/chat",
    accent: "#fa520f",
    mode: "native",
    glyph: "Wind",
  },
  {
    id: "copilot",
    name: "Copilot",
    url: "https://copilot.microsoft.com/",
    accent: "#0f6cbd",
    mode: "native",
    glyph: "Bot",
  },
  {
    id: "huggingface",
    name: "HuggingFace",
    url: "https://huggingface.co/chat/",
    accent: "#ffd21e",
    mode: "native",
    glyph: "Boxes",
  },
  {
    id: "aistudio",
    name: "AI Studio",
    url: "https://aistudio.google.com/prompts/new_chat",
    accent: "#8ab4f8",
    mode: "native",
    glyph: "FlaskConical",
  },
  {
    id: "openwebui",
    name: "Open WebUI",
    url: "http://localhost:3000/",
    accent: "#6ee7b7",
    mode: "iframe",
    hint: "Local — iframe-safe",
    glyph: "Server",
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    url: "http://localhost:1234/",
    accent: "#a78bfa",
    mode: "iframe",
    hint: "Local server UI",
    glyph: "HardDrive",
  },
  {
    id: "comfyui",
    name: "ComfyUI",
    url: "http://127.0.0.1:8188/",
    accent: "#f472b6",
    mode: "iframe",
    hint: "Local diffusion UI",
    glyph: "Workflow",
  },
  {
    id: "custom",
    name: "Custom URL",
    url: "",
    accent: "#6b7280",
    mode: "native",
    hint: "Any web app",
    glyph: "Link",
  },
];

export const presetById = (id: string | null): Preset | undefined =>
  id ? PRESETS.find((p) => p.id === id) : undefined;

/** Placeholders look like `{{topic}}`. */
export function extractVars(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g)) {
    if (m[1]) out.add(m[1]);
  }
  return [...out];
}

export function renderTemplate(
  body: string,
  values: Record<string, string>,
): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (whole, key: string) =>
    key in values ? values[key]! : whole,
  );
}

const t = (
  id: string,
  category: string,
  title: string,
  body: string,
): PromptTemplate => ({ id, category, title, body, vars: extractVars(body) });

/** Seed library. Users can add their own; both are persisted together. */
export const DEFAULT_TEMPLATES: PromptTemplate[] = [
  t(
    "tpl-critique",
    "Analysis",
    "Adversarial critique",
    "Critique the following as a skeptical domain expert. List concrete failure modes, hidden assumptions, and the strongest counterargument. Be specific; no generic advice.\n\n---\n{{content}}",
  ),
  t(
    "tpl-compare",
    "Analysis",
    "Cross-model comparison seed",
    "Answer the question below. Then, separately, state your confidence (0-100), the single fact you are least sure about, and what evidence would change your answer.\n\nQuestion: {{question}}",
  ),
  t(
    "tpl-refactor",
    "Code",
    "Refactor review",
    "Review this {{language}} code for correctness bugs first, then for simplification. Ignore style. For each finding give: file/line, why it is wrong, and the minimal fix.\n\n```{{language}}\n{{code}}\n```",
  ),
  t(
    "tpl-explain",
    "Code",
    "Explain like an architect",
    "Explain the architecture of the following at three levels: one sentence, one paragraph, and a component-by-component walkthrough with data flow.\n\n{{content}}",
  ),
  t(
    "tpl-rewrite",
    "Writing",
    "Tighten prose",
    "Rewrite the text below to be 40% shorter with no loss of meaning. Preserve technical precision. Return only the rewrite.\n\n{{content}}",
  ),
  t(
    "tpl-summarise",
    "Writing",
    "Structured summary",
    "Summarise the following into: (1) TL;DR in one sentence, (2) five key points, (3) open questions, (4) recommended next action.\n\n{{content}}",
  ),
  t(
    "tpl-benchmark",
    "Workbench",
    "Broadcast benchmark",
    "You are one of several models answering the same prompt in parallel for comparison. Answer directly and concisely, then add a one-line note on where you might be weakest.\n\nPrompt: {{prompt}}",
  ),
];
