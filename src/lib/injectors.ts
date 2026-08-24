/**
 * Prompt injection into an embedded AI web app.
 *
 * We cannot call into a third-party page's React state, so injection works
 * the way a browser extension would: locate the composer element, write to
 * it through the *native* value setter (so React's synthetic onChange fires),
 * then dispatch a bubbling `input` event.
 *
 * The generated script is handed to `Webview::eval` on the Rust side. It is
 * completely self-contained and must not assume anything about the host page
 * beyond the DOM.
 */

export interface SiteProfile {
  id: string;
  hosts: string[];
  /** Candidate composer selectors, tried in order. */
  input: string[];
  /** Candidate send-button selectors, tried in order. */
  send: string[];
}

export const SITE_PROFILES: SiteProfile[] = [
  {
    id: "chatgpt",
    hosts: ["chatgpt.com", "chat.openai.com"],
    input: ["#prompt-textarea", "div.ProseMirror[contenteditable='true']", "textarea"],
    send: ["button[data-testid='send-button']", "button[aria-label*='Send' i]"],
  },
  {
    id: "claude",
    hosts: ["claude.ai"],
    input: ["div.ProseMirror[contenteditable='true']", "div[contenteditable='true']"],
    send: ["button[aria-label*='Send' i]", "button[type='submit']"],
  },
  {
    id: "gemini",
    hosts: ["gemini.google.com", "aistudio.google.com"],
    input: [
      "div.ql-editor[contenteditable='true']",
      "textarea[aria-label*='prompt' i]",
      "div[contenteditable='true']",
      "textarea",
    ],
    send: ["button.send-button", "button[aria-label*='Send' i]", "button[aria-label*='Run' i]"],
  },
  {
    id: "deepseek",
    hosts: ["chat.deepseek.com"],
    input: ["textarea#chat-input", "textarea"],
    send: ["div[role='button'][aria-disabled='false']", "button[type='submit']"],
  },
  {
    id: "grok",
    hosts: ["grok.com", "x.com"],
    input: ["textarea", "div[contenteditable='true']"],
    send: ["button[type='submit']", "button[aria-label*='Submit' i]"],
  },
  {
    id: "perplexity",
    hosts: ["perplexity.ai", "www.perplexity.ai"],
    input: ["textarea[placeholder]", "div[contenteditable='true']", "textarea"],
    send: ["button[aria-label*='Submit' i]", "button[type='submit']"],
  },
  {
    id: "mistral",
    hosts: ["chat.mistral.ai"],
    input: ["textarea", "div[contenteditable='true']"],
    send: ["button[type='submit']", "button[aria-label*='Send' i]"],
  },
  {
    id: "copilot",
    hosts: ["copilot.microsoft.com"],
    input: ["textarea#userInput", "textarea", "div[contenteditable='true']"],
    send: ["button[title*='Submit' i]", "button[aria-label*='Submit' i]"],
  },
  {
    id: "huggingface",
    hosts: ["huggingface.co", "hf.co"],
    input: ["textarea[enterkeyhint]", "textarea"],
    send: ["button[type='submit']"],
  },
  {
    // Catch-all for local UIs (Open WebUI, LM Studio, self-hosted).
    id: "generic",
    hosts: ["*"],
    input: [
      "textarea:not([readonly]):not([disabled])",
      "div[contenteditable='true']",
      "input[type='text']:not([readonly])",
    ],
    send: ["button[type='submit']", "button[aria-label*='send' i]"],
  },
];

export function profileForUrl(url: string): SiteProfile {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    /* malformed URL — fall through to generic */
  }
  const hit = SITE_PROFILES.find(
    (p) => p.hosts.some((h) => h !== "*" && (host === h || host.endsWith("." + h))),
  );
  return hit ?? SITE_PROFILES[SITE_PROFILES.length - 1]!;
}

/**
 * UTF-8 safe base64. The prompt travels through a Rust string, a JS string
 * literal and a JSON payload; base64 removes every quoting and newline
 * hazard on that path.
 */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export interface InjectOptions {
  /** Append to whatever is already in the composer instead of replacing it. */
  append: boolean;
  /** Click the send button once the text lands. */
  autoSend: boolean;
  /** How long to keep retrying while the SPA finishes mounting, in ms. */
  timeoutMs?: number;
}

/**
 * Build the injection script for a given target URL.
 *
 * The script polls for the composer because these are all SPAs — after a
 * cold wake the webview may still be hydrating when we fire.
 */
export function buildInjectionScript(
  prompt: string,
  url: string,
  opts: InjectOptions,
): string {
  const profile = profileForUrl(url);
  const payload = toBase64(prompt);
  const inputSel = JSON.stringify(profile.input);
  const sendSel = JSON.stringify(profile.send);
  const timeout = opts.timeoutMs ?? 8000;

  return `(function(){
  try {
    var TEXT = new TextDecoder().decode(
      Uint8Array.from(atob(${JSON.stringify(payload)}), function(c){ return c.charCodeAt(0); })
    );
    var INPUTS = ${inputSel};
    var SENDS = ${sendSel};
    var APPEND = ${opts.append ? "true" : "false"};
    var AUTOSEND = ${opts.autoSend ? "true" : "false"};
    var DEADLINE = Date.now() + ${timeout};

    function visible(el){
      if (!el) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }

    function pick(list){
      for (var i = 0; i < list.length; i++) {
        var nodes = document.querySelectorAll(list[i]);
        for (var j = nodes.length - 1; j >= 0; j--) {
          if (visible(nodes[j])) return nodes[j];
        }
      }
      return null;
    }

    // Write through the prototype's native setter so React/Vue/Svelte see a
    // real value change rather than a silently mutated DOM node.
    function setNativeValue(el, value){
      var proto = el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) { desc.set.call(el, value); }
      else { el.value = value; }
    }

    function fill(el){
      el.focus();
      var isCE = el.isContentEditable;
      if (isCE) {
        var existing = APPEND ? (el.innerText || '') : '';
        // Select-all then insertText keeps the editor's own undo stack and
        // triggers its beforeinput/input pipeline (ProseMirror, Quill, Lexical).
        document.execCommand('selectAll', false, null);
        var ok = document.execCommand('insertText', false, existing + (existing ? '\\n\\n' : '') + TEXT);
        if (!ok) {
          el.textContent = existing + (existing ? '\\n\\n' : '') + TEXT;
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: TEXT, inputType: 'insertText' }));
        }
      } else {
        var prev = APPEND ? (el.value || '') : '';
        setNativeValue(el, prev + (prev ? '\\n\\n' : '') + TEXT);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        // Auto-growing textareas resize on this.
        el.style.height = 'auto';
        el.style.height = el.scrollHeight + 'px';
      }
      return true;
    }

    function send(){
      var btn = pick(SENDS);
      if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
        btn.click();
        return true;
      }
      // Fallback: most composers submit on Enter without Shift.
      var el = document.activeElement;
      if (el) {
        var ev = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        el.dispatchEvent(new KeyboardEvent('keydown', ev));
        el.dispatchEvent(new KeyboardEvent('keyup', ev));
        return true;
      }
      return false;
    }

    function attempt(){
      var el = pick(INPUTS);
      if (!el) {
        if (Date.now() < DEADLINE) { setTimeout(attempt, 180); }
        else { console.warn('[AI-Workbench] no composer found for injection'); }
        return;
      }
      fill(el);
      if (AUTOSEND) {
        // One frame of slack so the app's controlled input commits before
        // we ask it to submit; otherwise it sends an empty message.
        setTimeout(send, 140);
      }
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    attempt();
  } catch (e) {
    console.error('[AI-Workbench] injection failed', e);
  }
})();`;
}

/** Small utility script: scroll the embedded page to the newest message. */
export const SCROLL_BOTTOM_SCRIPT = `(function(){
  var el = document.scrollingElement || document.documentElement;
  el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
})();`;
