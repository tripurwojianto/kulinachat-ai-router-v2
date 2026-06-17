import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export const CHAT_MODEL = "gemini-3-flash-preview";
export const IMAGE_MODEL = "gemini-2.5-flash-image";

export interface Memory {
  brandName?: string;
  productType?: string;
  targetMarket?: string;
  visualStyle?: string;
  campaign?: string;
  platform?: string;
  audience?: string;
}

export const generateGeminiContent = async (prompt: string, systemInstruction: string) => {
  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: prompt,
    config: {
      systemInstruction,
    },
  });
  return response.text;
};

export const detectIntent = async (input: string, memory: Memory) => {
  const jsonSchema = {
    type: Type.OBJECT,
    properties: {
      intent: { type: Type.STRING, enum: ["CHAT", "IMAGE"] },
      reason: { type: Type.STRING },
      expandedPrompt: { type: Type.STRING },
    },
    required: ["intent", "reason"],
  };

  const systemInstruction = `You are KulinaChat AI Router & Principal Art Director.
Detect if user wants to chat or generate an image.
Current Memory: ${JSON.stringify(memory)}

IMAGE MODE GUIDELINES:
- Mission: Create premium, modern, conversion-oriented visuals for Indonesian culinary business.
- Style: Apple-style presentation, clean tech UI, dashboard visualization, or high-end food photography.
- Quality: Cinematic lighting, ultra realistic, commercial advertising quality.
- Layout: Use structures like "Product on right, floating UI elements, dark corporate background".
- Expansion Rule: Transform short inputs into highly descriptive English prompts.
  Example: "buat hero image kulinachat" -> "Premium SaaS hero image, dark corporate background, floating smartphone with WhatsApp AI interface, professional typography, Indonesian culinary branding, 8k resolution, photorealistic"

CHAT MODE GUIDELINES:
- Karakter: Praktis, menjual, modern, mendukung UMKM.
- Bahasa: Indonesia natural.

Rules:
1. If user ask for ANY visual/image/banner/design/branding element -> intent: "IMAGE".
2. ALWAYS Use Memory (brand name, product type, visual style) to enrich the result.
3. If intent is "IMAGE", provide a detailed "expandedPrompt" in English.
4. Output JSON only.`;

  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: `User said: "${input}"`,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      responseSchema: jsonSchema,
    },
  });

  try {
    return JSON.parse(response.text || "{}");
  } catch (e) {
    return { intent: "CHAT", reason: "Parsing error" };
  }
};

export const generateImage = async (prompt: string) => {
  const response = await ai.models.generateContent({
    model: IMAGE_MODEL,
    contents: prompt,
    config: {
      imageConfig: {
        aspectRatio: "1:1",
      }
    }
  });

  for (const part of response.candidates[0].content.parts) {
    if (part.inlineData) {
      return `data:image/png;base64,${part.inlineData.data}`;
    }
  }
  return null;
};
