import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

// Ultra-fast structured JSON generation model (minimal thinking by default)
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

function createAiClient() {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function generateWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: any;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status ?? err?.code;
      const msg = String(err?.message || "");
      const isTransient = status === 503 || status === 429 || /\b503\b|UNAVAILABLE|overloaded/i.test(msg);
      if (!isTransient || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

// Simple in-memory sliding-window rate limiter per IP (30 requests / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const ipHits = new Map<string, number[]>();

function apiRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const timestamps = (ipHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    return res.status(429).json({ error: "请求过于频繁，请稍后再试或先使用本地离线引擎。" });
  }
  timestamps.push(now);
  ipHits.set(ip, timestamps);
  if (ipHits.size > 500) {
    // Periodic cleanup to avoid unbounded memory growth
    for (const [key, list] of ipHits.entries()) {
      if (list.every((t) => now - t >= RATE_WINDOW_MS)) {
        ipHits.delete(key);
      }
    }
  }
  next();
}

function isAllowedCorsOrigin(origin: string, reqHost?: string): boolean {
  try {
    const parsed = new URL(origin);
    // Capacitor / Ionic native WebView origins
    if (
      origin === "https://localhost" ||
      origin === "capacitor://localhost" ||
      origin === "ionic://localhost"
    ) {
      return true;
    }
    // Local dev origins
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    // Configured APP_URL
    if (process.env.APP_URL) {
      try {
        const appUrl = new URL(process.env.APP_URL);
        if (parsed.origin === appUrl.origin) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }
    // Same host as request
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

const PAD_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "integer" },
    name: {
      type: "string",
      description: "Simplified Chinese two-part name separated by a space, e.g. '像素 重鼓'",
    },
    type: {
      type: "string",
      description: "'drum', 'bass', 'lead', or 'chord'",
    },
    synthParams: {
      type: "object",
      properties: {
        oscillatorType: {
          type: "string",
          description: "'square', 'sawtooth', 'triangle', or 'pwm'",
        },
      },
      required: ["oscillatorType"],
    },
    sequence: {
      type: "array",
      items: { type: ["string", "null"] },
      description:
        "Array of exactly 16 elements. Single note like 'C4', space-separated triad for chords like 'C3 Eb3 G3', or null.",
    },
  },
  required: ["id", "name", "type", "synthParams", "sequence"],
};

const KIT_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Short catchy Simplified Chinese title for this arcade kit (4 to 12 Chinese characters)",
    },
    key: { type: "string", description: "Musical key, e.g. 'C Minor'" },
    tempo: { type: "integer", description: "BPM between 75 and 175, e.g. 124" },
    pads: {
      type: "array",
      items: PAD_SCHEMA,
    },
  },
  required: ["title", "key", "tempo", "pads"],
};

const NOTE_TOKEN_RE = /^[A-Ga-g][#b]?[0-8]$/;

function sanitizeSequence(seq: unknown): (string | null)[] {
  const arr = Array.isArray(seq) ? seq : [];
  return Array.from({ length: 16 }, (_, i) => {
    const val = arr[i];
    if (typeof val === "string" && val.trim() && val.trim().toLowerCase() !== "null") {
      const tokens = val
        .trim()
        .split(/[\s,]+/)
        .filter((tok) => NOTE_TOKEN_RE.test(tok))
        .slice(0, 4);
      if (tokens.length > 0) {
        return tokens.join(" ");
      }
    }
    return null;
  });
}

function sanitizePad(raw: any, fallbackId: number, fallbackType?: string) {
  const validTypes = new Set(["drum", "bass", "lead", "chord"]);
  const validOsc = new Set(["square", "sawtooth", "triangle", "pwm"]);
  const type = validTypes.has(String(raw?.type || "").toLowerCase())
    ? String(raw.type).toLowerCase()
    : fallbackType || "lead";
  const osc = validOsc.has(String(raw?.synthParams?.oscillatorType || "").toLowerCase())
    ? String(raw.synthParams.oscillatorType).toLowerCase()
    : type === "drum"
      ? "triangle"
      : "square";

  return {
    id: typeof raw?.id === "number" ? raw.id : fallbackId,
    name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 20) : "像素 音色",
    type,
    volume: 0.85,
    synthParams: { oscillatorType: osc },
    sequence: sanitizeSequence(raw?.sequence),
  };
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 2);
  const PORT = 3000;

  app.use(express.json({ limit: "16kb" }));

  // Scoped CORS policy: allow app origins and Capacitor Android/iOS WebViews
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    const reqHost = req.headers["x-forwarded-host"]?.toString() || req.headers.host;
    if (origin && isAllowedCorsOrigin(origin, reqHost)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  app.use("/api", apiRateLimit);

  // API Route: Generate Full 8-Pad Kit
  app.post("/api/generate-kit", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "服务器未配置 GEMINI_API_KEY。" });
      }

      const { vibe, musicKey, prompt: customPrompt } = req.body || {};
      const cleanCustomPrompt = typeof customPrompt === "string" ? customPrompt.trim().slice(0, 160) : "";
      const hasPresetVibe = Boolean(vibe && vibe !== "Random" && vibe !== "Vibe");

      const vibeParts: string[] = [];
      if (hasPresetVibe) vibeParts.push(`Base arcade style: ${String(vibe).slice(0, 60)}`);
      if (cleanCustomPrompt) vibeParts.push(`User custom scene/mood prompt: "${cleanCustomPrompt}"`);
      const vibeText = vibeParts.length
        ? `${vibeParts.join(". ")}.`
        : "Choose an inspiring retro arcade video game vibe.";

      const keyText =
        musicKey && musicKey !== "Random" && musicKey !== "Keys"
          ? `Force the key to be EXACTLY: ${String(musicKey).slice(0, 30)}.`
          : "Choose a musical key that best fits the vibe (e.g. 'C Minor', 'F# Minor', 'G Major').";

      const ai = createAiClient();
      const inputPrompt = `You are a retro arcade chiptune music producer. Create an 8-pad Glitch-Pad kit.
Make the music sound like authentic 8-bit or 16-bit video game chiptune music.
${vibeText}
${keyText}
Ensure all notes across all 8 pads are strictly in key and rhythmically lock together.
There must be exactly 8 pads with ids 0 through 7: 2 drums (id 0 kick, id 1 snare/hi-hat), 2 basslines (id 2-3), 2 leads (id 4-5), 2 chords (id 6-7).
For each sequence, provide an array of exactly 16 elements (16th notes in a 4/4 bar).
- For drums/bass/lead: single note names like "C3", "Eb4", "G2", or null.
- For chords (id 6-7): space-separated 3-note triads in key like "C3 Eb3 G3" or null.
Provide a catchy Simplified Chinese 'title' (4-10 Chinese characters) capturing the scene.
IMPORTANT: Each pad's 'name' MUST be in Simplified Chinese (简体中文), formatted as EXACTLY TWO 2-character Chinese words separated by a single space. Examples: "像素 重鼓", "脉冲 军鼓", "激光 贝斯", "霓虹 低音", "街机 主音", "星际 旋律", "芯片 和弦", "复古 琶音".`;

      const interaction = await generateWithRetry(() =>
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: inputPrompt,
          store: false,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: KIT_SCHEMA,
          },
        })
      );

      const jsonStr = interaction.output_text?.trim() || "";
      if (!jsonStr) {
        throw new Error("AI 返回内容为空");
      }

      const rawKit = JSON.parse(jsonStr);
      const rawPads = Array.isArray(rawKit.pads) ? rawKit.pads.slice(0, 8) : [];
      const fallbackTypes = ["drum", "drum", "bass", "bass", "lead", "lead", "chord", "chord"];
      const pads = Array.from({ length: 8 }, (_, idx) =>
        sanitizePad(rawPads[idx], idx, fallbackTypes[idx])
      );

      const kit = {
        id: `kit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title:
          typeof rawKit.title === "string" && rawKit.title.trim()
            ? rawKit.title.trim().slice(0, 24)
            : cleanCustomPrompt
              ? cleanCustomPrompt.slice(0, 14)
              : "AI 街机套件",
        key: typeof rawKit.key === "string" && rawKit.key.trim() ? rawKit.key.trim().slice(0, 24) : "C Minor",
        tempo: Math.max(70, Math.min(180, Number(rawKit.tempo) || 124)),
        vibe: hasPresetVibe ? String(vibe).slice(0, 60) : undefined,
        prompt: cleanCustomPrompt || undefined,
        source: "ai" as const,
        createdAt: Date.now(),
        pads,
      };

      res.json(kit);
    } catch (error: any) {
      console.error("Failed to generate kit:", error);
      res.status(500).json({ error: error.message || "生成音色套件失败。" });
    }
  });

  // API Route: Regenerate a Single Pad harmonically locked to the current kit
  app.post("/api/regenerate-pad", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "服务器未配置 GEMINI_API_KEY。" });
      }

      const { musicKey, vibe, prompt: customPrompt, padId, padType, existingNames } = req.body || {};
      const targetId = typeof padId === "number" && padId >= 0 && padId <= 7 ? padId : 0;
      const targetType = ["drum", "bass", "lead", "chord"].includes(String(padType))
        ? String(padType)
        : "lead";
      const cleanCustomPrompt = typeof customPrompt === "string" ? customPrompt.trim().slice(0, 160) : "";
      const avoidNames = Array.isArray(existingNames)
        ? existingNames
            .slice(0, 8)
            .map((n) => String(n).slice(0, 20))
            .join("、")
        : "";

      const ai = createAiClient();
      const noteHint =
        targetType === "chord"
          ? 'Use space-separated 3-note triads in key like "C3 Eb3 G3" or null.'
          : 'Use standard note names like "C3", "Eb4", or null.';

      const inputPrompt = `You are a retro arcade chiptune music producer.
Generate ONE fresh replacement pad for an existing 8-pad chiptune kit so it blends harmoniously with the rest of the kit.
Key: ${String(musicKey || "C Minor").slice(0, 30)} (ALL notes MUST strictly stay in this key).
Style/Vibe: ${vibe && vibe !== "Random" && vibe !== "Vibe" ? String(vibe).slice(0, 60) : "Retro arcade chiptune"}.
${cleanCustomPrompt ? `Custom scene prompt: "${cleanCustomPrompt}".` : ""}
Target pad id: ${targetId}
Target pad type: "${targetType}" (keep this exact type).
${avoidNames ? `Do NOT reuse these existing pad names: ${avoidNames}.` : ""}
Provide a fresh, distinct 16-element sequence (16th notes in a 4/4 bar). ${noteHint}
IMPORTANT: 'name' MUST be in Simplified Chinese (简体中文), formatted as EXACTLY TWO 2-character Chinese words separated by a single space (e.g. "霓虹 贝斯", "脉冲 主音").`;

      const interaction = await generateWithRetry(() =>
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: inputPrompt,
          store: false,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: PAD_SCHEMA,
          },
        })
      );

      const jsonStr = interaction.output_text?.trim() || "";
      if (!jsonStr) {
        throw new Error("AI 返回内容为空");
      }

      const rawPad = JSON.parse(jsonStr);
      const pad = sanitizePad(rawPad, targetId, targetType);
      res.json(pad);
    } catch (error: any) {
      console.error("Failed to regenerate pad:", error);
      res.status(500).json({ error: error.message || "单垫重生成失败。" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(["/server.cjs", "/server.cjs.map"], (_req: any, res: any) => res.status(404).end());
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
