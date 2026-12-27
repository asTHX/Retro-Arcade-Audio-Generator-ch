import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel, Type, Schema } from "@google/genai";

const ALLOWED_MODELS = new Set(["gemini-3.1-flash-lite", "gemini-3.8-flash"]);

function resolveModel(rawModel: unknown): string {
  if (typeof rawModel === "string" && ALLOWED_MODELS.has(rawModel.trim())) {
    return rawModel.trim();
  }
  return "gemini-3.1-flash-lite";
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
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 2);
  const PORT = 3000;

  app.use(express.json());

  // Allow cross-origin requests from Capacitor Android/iOS WebViews
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  // API Route: Generate Kit
  app.post("/api/generate-kit", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: "服务器未配置 GEMINI_API_KEY。" });
      }

      const { vibe, musicKey, prompt: customPrompt, model } = req.body || {};
      const effectiveVibe = vibe && vibe !== 'Random' && vibe !== 'Vibe'
        ? vibe
        : (typeof customPrompt === 'string' && customPrompt.trim() ? customPrompt.trim() : '');
      const vibeText = effectiveVibe ? `The style/vibe should be: ${effectiveVibe}.` : 'Choose a random arcade/retro video game vibe.';
      const keyText = musicKey && musicKey !== 'Random' && musicKey !== 'Keys' ? `Force the key to be EXACTLY: ${musicKey}.` : 'Choose a random musical key.';
      const selectedModel = resolveModel(model);

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `You are a retro arcade music producer AI. Create a 8-pad Glitch-Pad kit.
Make the music sound like a retro 8-bit or 16-bit video game (chiptune).
${vibeText}
${keyText}
Ensure all notes are perfectly in key.
The output must be a valid JSON object matching the requested schema.
There must be exactly 8 pads. 
Mix different types: e.g. 2 drums (kick/snare), 2 basslines, 2 leads, 2 chords.
For sequences, provide an array of exactly 16 elements (16th notes in a 4/4 bar). Use note names like "C3", "Eb4", or null for a rest.
IMPORTANT: Each pad's 'name' MUST be in Simplified Chinese (简体中文), formatted as EXACTLY TWO 2-character Chinese words separated by a single space (total 4 Chinese characters + 1 space), capturing the retro arcade / chiptune vibe. Examples: "像素 重鼓", "脉冲 军鼓", "激光 贝斯", "霓虹 低音", "街机 主音", "星际 旋律", "芯片 和弦", "复古 琶音".`;

      const responseSchema: Schema = {
        type: Type.OBJECT,
        properties: {
          key: { type: Type.STRING, description: "Musical key, e.g. 'C Minor'" },
          tempo: { type: Type.INTEGER, description: "BPM, e.g. 120" },
          pads: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.INTEGER },
                name: { type: Type.STRING, description: "Simplified Chinese two-part name separated by a space, e.g. '像素 重鼓'" },
                type: { type: Type.STRING, description: "'drum', 'bass', 'lead', or 'chord'" },
                synthParams: {
                  type: Type.OBJECT,
                  properties: {
                    oscillatorType: { type: Type.STRING, description: "'square', 'sawtooth', 'triangle', or 'pwm'" }
                  },
                  required: ["oscillatorType"]
                },
                sequence: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING, nullable: true },
                  description: "Array of exactly 16 elements, either note names like 'C4' or null."
                }
              },
              required: ["id", "name", "type", "synthParams", "sequence"]
            }
          }
        },
        required: ["key", "tempo", "pads"]
      };

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: selectedModel,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            ...(selectedModel === "gemini-3.8-flash"
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        })
      );

      const jsonStr = response.text || '';

      if (!jsonStr) {
        throw new Error("Empty response from AI");
      }

      const kit = JSON.parse(jsonStr);
      res.json(kit);
    } catch (error: any) {
      console.error("Failed to generate kit:", error);
      res.status(500).json({ error: error.message || "生成音色套件失败。" });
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
    const distPath = path.join(process.cwd(), 'dist');
    app.use(["/server.cjs", "/server.cjs.map"], (_req: any, res: any) => res.status(404).end());
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
