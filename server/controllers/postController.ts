import { Request, Response } from "express";
import { AuthRequest } from "../middlewares/authMiddlewware.js";
import { GoogleGenAI } from "@google/genai";
import { cloudinary } from "../config/cloudinary.js";
import { Generation } from "../models/Generation.js";
import { Post } from "../models/Post.js";
import { generateSocialMediaImage, getActiveImageProvider } from "../services/imageService.js";


// Get AI status
// GET /api/posts/ai-status
export const getAiStatus = async (_req: Request, res: Response): Promise<void> => {
    try {
        const status = getActiveImageProvider();
        res.json(status);
    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
};

// Generate post
// POST /api/posts/generate
export const generatePost = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { prompt, tone, generateImage } = req.body;
        if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
            res.status(400).json({ message: "Prompt is required" });
            return;
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if(!apiKey){
            res.status(400).json({message: "Gemini API Key is missing. Please add it to your server/.env file." });
            return;
        }

        const ai = new GoogleGenAI({apiKey});

        // Generate Text with commercial photography & content prompt directives
        const textResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: `You are an elite social media strategist and commercial art director.
Create a high-performing social media post based on this user idea: "${prompt}". 
Tone: ${tone}. 
Include a captivating caption, relevant trending hashtags, and engaging call-to-action.
Format the response as a valid JSON object with "content" and "imagePrompt" fields.
- "content": The ready-to-publish social media text.
- "imagePrompt": A prompt for a modern AI image generator (like FLUX.1 / Midjourney) to produce a breathtaking, award-winning commercial photograph or clean 3D graphic. Describe exact visual elements: subject, environment, lighting (e.g. golden hour, soft studio softbox, dramatic volumetric rim light), camera angle (e.g. eye-level macro, 50mm f/1.4 lens, shallow depth of field), textures, color palette, and high-end aesthetic.
IMPORTANT for "imagePrompt":
- NEVER ask the image generator to render text, slogans, badges, words, or logos (AI image generators garble text).
- Focus 100% on visual imagery, realistic lighting, and photorealistic details.
- Avoid vague terms; specify tangible, high-detail objects and scenes.`,
        });

        let content = "";
        let imagePrompt = prompt;

        try {
            const rawText = textResponse.text || "";
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            const data = jsonMatch ? JSON.parse(jsonMatch[0]) : {content: rawText, imagePrompt: prompt};
            content = data.content;
            imagePrompt = data.imagePrompt;
        } catch (e) {
            content = textResponse.text || ""
        }

        let mediaUrl = "";
        if(generateImage){
           try {
                mediaUrl = await generateSocialMediaImage({
                    prompt,
                    imagePrompt,
                });
           } catch (err: any) {
                console.error("Image generation failed:", err?.message || err);
           } 
        }

         // Save generation to DB
          const generation = await Generation.create({
            user: req.user._id,
            prompt,
            content,
            mediaUrl,
            mediaType: mediaUrl ? "image" : undefined,
            tone
          })

          res.json(generation)
        
    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
}


// Get generations
// GET /api/posts/generations
export const getGenerations = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const generations = await Generation.find({user: req.user._id}).sort({createdAt: -1})
        res.json(generations)
    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
}


// Get posts
// GET /api/posts
export const getPosts = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const posts = await Post.find({user: req.user._id})
        res.json(posts)
    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
}


// Schedule post
// POST /api/posts
export const schedulePost = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { content, platforms, scheduledFor, status } = req.body;

        if (!content || typeof content !== "string" || !content.trim()) {
            res.status(400).json({ message: "Post content is required" });
            return;
        }

        const parsedDate = scheduledFor ? new Date(scheduledFor) : null;
        if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
            res.status(400).json({ message: "Valid scheduledFor date is required" });
            return;
        }

        // Parse platforms if it comes as a stringified array from FormData
        let parsedPlatforms = platforms;
        if(typeof platforms === "string"){
            try {
                parsedPlatforms = JSON.parse(platforms)
            } catch (e) {
                parsedPlatforms = platforms.split(",").map((p: string) => p.trim()).filter(Boolean);
            }
        }

        if (!Array.isArray(parsedPlatforms) || parsedPlatforms.length === 0) {
            res.status(400).json({ message: "Select at least one platform" });
            return;
        }

        let mediaUrl: string | undefined = req.body.mediaUrl;
        let mediaType: "image" | "video" | undefined = req.body.mediaType;

        if (parsedPlatforms.includes("instagram") && !mediaUrl && !req.file) {
            res.status(400).json({ message: "Instagram requires an image or video" });
            return;
        }

        const safeStatus = status === "draft" ? "draft" : "scheduled";

        if(req.file){
            try {
                const result = await new Promise<any>((resolve, reject)=>{
                    const stream = cloudinary.uploader.upload_stream({resource_type: "auto", folder: "social-scheduler"}, (error, result)=>{
                        if(error) reject(error);
                        else resolve(result)
                    });
                    stream.end(req.file!.buffer);
                });
                mediaUrl = result.secure_url;
                mediaType = result.resource_type === "video" ? "video" : "image";
            } catch (uploadError: any) {
                console.error("Cloudinary upload failed:", uploadError?.message || uploadError);
                const isForbidden = uploadError?.http_code === 403 || uploadError?.message?.includes("403") || uploadError?.message?.includes("permissions");
                const errorMsg = isForbidden
                    ? "Cloudinary upload failed (403 Forbidden): Your Cloudinary API key lacks 'create' (upload) permissions. Please update your API key in server/.env with a master/full-access API key."
                    : (uploadError?.message || "Media upload failed");
                res.status(uploadError?.http_code || 500).json({ message: errorMsg });
                return;
            }
        }

        const post = await Post.create({
            user: req.user._id,
            content: content.trim(),
            platforms: parsedPlatforms,
            mediaUrl,
            mediaType,
            scheduledFor: parsedDate,
            status: safeStatus,
        })
        res.status(201).json(post)

    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
}