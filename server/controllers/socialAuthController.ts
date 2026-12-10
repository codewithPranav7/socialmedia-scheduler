import { Request, Response } from "express";
import zernio from "../config/zernio.js";
import { User } from "../models/User.js";
import { Account } from "../models/Account.js";
import { AuthRequest } from "../middlewares/authMiddlewware.js";

// Helper to ensure each user has their own isolated Zernio Profile.
const getOrCreateZernioProfile = async (user: any): Promise<string> => {
    try {
        // 1. Reuse the user's already-assigned Zernio profile if it still exists
        if (user.zernioProfileId) {
            try {
                const existing = await zernio.profiles.getProfile({
                    path: { profileId: user.zernioProfileId },
                });
                const existingProfile = (existing.data as any)?.profile || existing.data;
                if (existingProfile) {
                    return user.zernioProfileId;
                }
            } catch {
                // Profile no longer exists in Zernio; proceed to create/claim one
            }
        }

        // 2. Create a dedicated Zernio profile for this user
        try {
            const createResult = await zernio.profiles.createProfile({
                body: {
                    name: `${user.name || user.email} (${user._id.toString().slice(-6)})`,
                } as any,
            });
            const created = (createResult.data as any)?.profile || createResult.data;
            const pid = created?.profileKey || created?._id || created?.id;

            if (pid) {
                await User.findByIdAndUpdate(user._id, { zernioProfileId: pid });
                return pid;
            }
        } catch (createErr: any) {
            // If Zernio rejects creating another profile (e.g. plan limit), check if an unclaimed profile exists
            const result = await zernio.profiles.listProfiles();
            const data = result.data as any;
            const profiles: any[] = Array.isArray(data) ? data : data?.profiles || data?.data || [];

            for (const p of profiles) {
                const pid = p.profileKey || p._id || p.id;
                if (!pid) continue;
                const alreadyClaimed = await User.findOne({
                    zernioProfileId: pid,
                    _id: { $ne: user._id },
                });
                if (!alreadyClaimed) {
                    await User.findByIdAndUpdate(user._id, { zernioProfileId: pid });
                    return pid;
                }
            }

            const errMsg = createErr?.response?.data?.message || createErr?.message || "Failed to create Zernio profile";
            throw new Error(
                `Unable to provision a dedicated social workspace for this user (${errMsg}). If you are on a single-profile Zernio plan, upgrade your Zernio plan to support multiple independent users.`
            );
        }

        throw new Error("Failed to create Zernio profile — no ID returned");
    } catch (error: any) {
        console.error("getOrCreateZernioProfile Error:", error?.message || error);
        throw error;
    }
};


// Generate OAuth authorization URL
// GET /api/auth/:platform
export const generateAuthUrl = async (req: AuthRequest, res: Response) : Promise<void>=> {
    try {
        const {platform} = req.params;
        const profileId = await getOrCreateZernioProfile(req.user);

        const origin = req.headers.origin || "http://localhost:5173";
        const redirectUrl = `${origin}/accounts`;

        const result = await zernio.connect.getConnectUrl({
            path: {platform: platform as any},
            query: {
                profileId,
                redirect_url: redirectUrl
            }
        })

        const data = result.data as any;
        console.log("getConnectUrl response:", JSON.stringify(data, null, 2))

        const authUrl = data.authUrl;
        if(!authUrl){
            throw new Error(`Zernio returned no authUrl. Full response: ${JSON.stringify(data)}`)
        }

        res.json({url: authUrl})

    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error"})
    }
}

// Sync connected accounts from Zernio into MongoDB
// GET /api/auth/sync
export const syncAccounts = async (req: AuthRequest, res: Response) : Promise<void>=>{
    try {
        const profileId = await getOrCreateZernioProfile(req.user);
        const result = await zernio.accounts.listAccounts({
            query: {profileId} as any
        })

        const data = result.data as any;
        const zernioAccounts: any[] = data?.accounts || (Array.isArray(data) ? data : []);
        const supportedPlatforms = ["twitter", "linkedin", "facebook", "instagram"];
        const syncedAccounts = [];

        const validZernioIds: string[] = [];

        for(const zAccount of zernioAccounts){
            if (zAccount.profileId && zAccount.profileId !== profileId) {
                continue;
            }
            const zid = zAccount._id || zAccount.id;
            if(!zid){
                console.warn("Skipping account with no ID:", zAccount);
                continue;
            }

            validZernioIds.push(zid);

            const rawPlatform = (zAccount.platform || zAccount.type || "").toLowerCase();
            const normalizedPlatform = supportedPlatforms.find((p)=>rawPlatform.includes(p));

            if(!normalizedPlatform){
                console.log(`Skipping unsupported platform: "${rawPlatform}"`);
                continue;
            }

            const account = await Account.findOneAndUpdate(
                {zernioAccountId: zid, user: req.user._id},
                {
                    user: req.user._id,
                    platform: normalizedPlatform,
                    handle: zAccount.username || zAccount.name || zAccount.handle || "Unknown",
                    zernioAccountId: zid,
                    status: "connected",
                    avatarUrl: zAccount.avatarUrl || zAccount.picture || zAccount.profile_image_url,
                },
                {upsert: true, returnDocument: 'after'}
            )
            syncedAccounts.push(account)
        }

        // Clean up any accounts in MongoDB that no longer exist in Zernio
        await Account.deleteMany({
            user: req.user._id,
            zernioAccountId: { $nin: validZernioIds }
        });

        res.json(syncedAccounts)
    } catch (error: any) {
        res.status(500).json({ message: error?.message || "Server error" });
    }
}