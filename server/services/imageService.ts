import { InferenceClient } from "@huggingface/inference";
import { GoogleGenAI } from "@google/genai";
import { cloudinary } from "../config/cloudinary.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import axios from "axios";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, "../uploads");

// Ensure uploads directory exists
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

export interface ImageGenerationOptions {
    prompt: string;
    imagePrompt?: string;
}

export interface ImageProviderStatus {
    provider: string;
    model: string;

    isHighQuality: boolean;
    setupGuideUrl?: string;
}

/**
 * Returns the currently active AI image engine status based on configured environment variables.
 */
export const getActiveImageProvider = (): ImageProviderStatus => {
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0) {
        return {
            provider: "Google Gemini AI",
            model: "Gemini 2.5 + FLUX Studio",
            isHighQuality: true,
            setupGuideUrl: "https://aistudio.google.com",
        };
    }

    if (process.env.POLLINATIONS_API_KEY && process.env.POLLINATIONS_API_KEY.trim().length > 0) {
        return {
            provider: "Pollinations AI",
            model: "FLUX HD",
            isHighQuality: true,
            setupGuideUrl: "https://enter.pollinations.ai",
        };
    }

    if (process.env.TOGETHER_API_KEY && process.env.TOGETHER_API_KEY.trim().length > 0) {
        return {
            provider: "Together AI",
            model: "FLUX.1-schnell",
            isHighQuality: true,
            setupGuideUrl: "https://together.ai",
        };
    }

    if (process.env.HF_TOKEN && process.env.HF_TOKEN.trim().length > 0) {
        return {
            provider: "Hugging Face",
            model: "FLUX.1-schnell",
            isHighQuality: true,
            setupGuideUrl: "https://huggingface.co/settings/tokens",
        };
    }

    return {
        provider: "Pollinations (Community Tier)",
        model: "Sana (Standard)",
        isHighQuality: false,
        setupGuideUrl: "https://aistudio.google.com",
    };
};

/**
 * Enhances a raw prompt with commercial photography and aesthetic directives.
 */
const enhancePromptForQuality = (rawPrompt: string): string => {
    let clean = rawPrompt.trim();
    // Remove enclosing quotes or redundant labels
    clean = clean.replace(/^["'`]|["'`]$/g, "");
    clean = clean.replace(/^(image prompt:?|prompt:?)/i, "").trim();

    const qualityModifiers = [
        "award-winning commercial photography",
        "shot on 50mm f/1.8 lens",
        "cinematic studio lighting",
        "8k resolution",
        "crisp textures",
        "photorealistic",
        "clean elegant composition",
        "hyper-detailed",
        "no distorted limbs",
        "no watermarks",
        "no messy text",
    ].join(", ");

    return `${clean}, ${qualityModifiers}`;
};

/**
 * Attempts to upload an image buffer or URL to Cloudinary,
 * falling back to local static storage or direct URL if Cloudinary fails (e.g. 403 Forbidden).
 */
const saveOrUploadImage = async (
    source: Buffer | string,
    mimeType: "image/jpeg" | "image/png" = "image/jpeg"
): Promise<string> => {
    // 1. Try Cloudinary
    try {
        if (typeof source === "string") {
            const uploadResult = await cloudinary.uploader.upload(source, {
                folder: "ai-generations",
            });
            if (uploadResult?.secure_url) {
                return uploadResult.secure_url;
            }
        } else {
            const uploadResult = await new Promise<any>((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    { folder: "ai-generations", resource_type: "image" },
                    (error, result) => {
                        if (error) reject(error);
                        else resolve(result);
                    }
                );
                stream.end(source);
            });
            if (uploadResult?.secure_url) {
                return uploadResult.secure_url;
            }
        }
    } catch (cloudinaryErr: any) {
        console.warn(
            "[ImageService] Cloudinary upload unavailable or returned 403. Using storage fallback:",
            cloudinaryErr?.message || cloudinaryErr
        );
    }

    // 2. Fallback handling
    if (typeof source === "string") {
        // If it was already a valid public HTTPS URL, use it directly
        return source;
    }

    // If source is a Buffer and Cloudinary failed, save locally to server/uploads
    const ext = mimeType === "image/png" ? "png" : "jpg";
    const filename = `ai-gen-${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
    const localFilePath = path.join(uploadsDir, filename);

    fs.writeFileSync(localFilePath, source);

    const port = process.env.PORT || 3000;
    const baseUrl = process.env.SERVER_URL || `http://localhost:${port}`;
    return `${baseUrl}/uploads/${filename}`;
};

/**
 * Main generator: Tries providers in order of quality (Hugging Face FLUX -> Pollinations API -> Together AI -> Community Fallback)
 */
export const generateSocialMediaImage = async (
    options: ImageGenerationOptions
): Promise<string> => {
    const rawPrompt = options.imagePrompt || options.prompt;
    const enhancedPrompt = enhancePromptForQuality(rawPrompt);
    const seed = Math.floor(Math.random() * 10000000);

    // -------------------------------------------------------------
    // PROVIDER 0: Google Gemini Image Model (gemini-2.5-flash-image)
    // Uses GEMINI_API_KEY. (If billing is attached on Google AI Studio, works natively; otherwise gracefully falls back)
    // -------------------------------------------------------------
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
        try {
            console.log("[ImageService] Checking Google Gemini Image model...");
            const ai = new GoogleGenAI({ apiKey: geminiKey });
            const response = await ai.models.generateContent({
                model: "gemini-2.5-flash-image",
                contents: `Generate a high resolution photorealistic commercial photograph: ${enhancedPrompt}`,
            });

            const parts = response.candidates?.[0]?.content?.parts || [];
            for (const part of parts) {
                if (part.inlineData && part.inlineData.data) {
                    const mime = part.inlineData.mimeType || "image/jpeg";
                    const buffer = Buffer.from(part.inlineData.data, "base64");
                    const resultUrl = await saveOrUploadImage(buffer, mime.includes("png") ? "image/png" : "image/jpeg");
                    console.log("[ImageService] Google Gemini Image generation successful:", resultUrl);
                    return resultUrl;
                }
            }
        } catch (geminiErr: any) {
            console.warn(
                "[ImageService] Note: Google Gemini image generation free-tier quota is 0 without billing on Google AI Studio. Seamlessly using FLUX engine fallback."
            );
        }
    }

    // -------------------------------------------------------------
    // PROVIDER 1: Hugging Face Serverless Inference API (FLUX.1-schnell)
    // 100% Free token from huggingface.co/settings/tokens
    // -------------------------------------------------------------
    const hfToken = process.env.HF_TOKEN?.trim();
    if (hfToken) {
        try {
            console.log("[ImageService] Generating with Hugging Face FLUX.1-schnell...");
            const client = new InferenceClient(hfToken);

            let imageResult: any = null;
            try {
                imageResult = await client.textToImage({
                    model: "black-forest-labs/FLUX.1-schnell",
                    inputs: enhancedPrompt,
                });
            } catch (fluxErr: any) {
                console.warn(
                    "[ImageService] FLUX.1-schnell failed or loading, falling back to SDXL on HF:",
                    fluxErr?.message || fluxErr
                );
                imageResult = await client.textToImage({
                    model: "stabilityai/stable-diffusion-xl-base-1.0",
                    inputs: enhancedPrompt,
                });
            }

            if (imageResult) {
                let buffer: Buffer;
                if (typeof imageResult === "string") {
                    if (imageResult.startsWith("data:")) {
                        const base64Data = imageResult.replace(/^data:image\/\w+;base64,/, "");
                        buffer = Buffer.from(base64Data, "base64");
                    } else {
                        buffer = Buffer.from(imageResult);
                    }
                } else if (imageResult && typeof imageResult.arrayBuffer === "function") {
                    const arrayBuffer = await imageResult.arrayBuffer();
                    buffer = Buffer.from(arrayBuffer);
                } else {
                    buffer = Buffer.from(imageResult);
                }

                const resultUrl = await saveOrUploadImage(buffer, "image/jpeg");
                console.log("[ImageService] Hugging Face generation successful:", resultUrl);
                return resultUrl;
            }
        } catch (hfErr: any) {
            console.error(
                "[ImageService] Hugging Face inference failed, falling back to next provider:",
                hfErr?.message || hfErr
            );
        }
    }

    // -------------------------------------------------------------
    // PROVIDER 2: Pollinations AI with API Key
    // Free secret key from enter.pollinations.ai
    // -------------------------------------------------------------
    const pollinationsKey = process.env.POLLINATIONS_API_KEY?.trim();
    if (pollinationsKey) {
        try {
            console.log("[ImageService] Generating with Pollinations AI (FLUX with Key)...");
            const encodedPrompt = encodeURIComponent(enhancedPrompt);
            const genUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?model=flux&width=1024&height=1024&nologo=true&seed=${seed}&key=${pollinationsKey}`;

            const resultUrl = await saveOrUploadImage(genUrl);
            console.log("[ImageService] Pollinations with key successful:", resultUrl);
            return resultUrl;
        } catch (pollKeyErr: any) {
            console.error(
                "[ImageService] Pollinations with key failed, falling back:",
                pollKeyErr?.message || pollKeyErr
            );
        }
    }

    // -------------------------------------------------------------
    // PROVIDER 3: Together AI (FLUX.1-schnell)
    // Free $5 trial credit from together.ai
    // -------------------------------------------------------------
    const togetherKey = process.env.TOGETHER_API_KEY?.trim();
    if (togetherKey) {
        try {
            console.log("[ImageService] Generating with Together AI FLUX.1-schnell...");
            const response = await axios.post(
                "https://api.together.xyz/v1/images/generations",
                {
                    model: "black-forest-labs/FLUX.1-schnell",
                    prompt: enhancedPrompt,
                    width: 1024,
                    height: 1024,
                    steps: 4,
                    n: 1,
                    response_format: "b64_json",
                },
                {
                    headers: {
                        Authorization: `Bearer ${togetherKey}`,
                        "Content-Type": "application/json",
                    },
                    timeout: 45000,
                }
            );

            const b64 = response.data?.data?.[0]?.b64_json;
            if (b64) {
                const buffer = Buffer.from(b64, "base64");
                const resultUrl = await saveOrUploadImage(buffer, "image/jpeg");
                console.log("[ImageService] Together AI FLUX generation successful:", resultUrl);
                return resultUrl;
            }
        } catch (togetherErr: any) {
            console.error(
                "[ImageService] Together AI failed, falling back:",
                togetherErr?.message || togetherErr
            );
        }
    }

    // -------------------------------------------------------------
    // PROVIDER 4: Fallback to Pollinations Community Free Tier
    // Works without any key, but limited quality.
    // -------------------------------------------------------------
    console.warn(
        "[ImageService] Note: No free API key (HF_TOKEN or POLLINATIONS_API_KEY) detected. Using standard free tier. To enable 4K FLUX studio realism, add HF_TOKEN=... in server/.env (free at huggingface.co/settings/tokens)."
    );
    const encodedPrompt = encodeURIComponent(enhancedPrompt);
    const communityUrl = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&nologo=true&seed=${seed}`;

    try {
        return await saveOrUploadImage(communityUrl);
    } catch (fallbackErr: any) {
        console.warn("[ImageService] Fallback upload failed, using raw URL:", fallbackErr?.message);
        return communityUrl;
    }
};
