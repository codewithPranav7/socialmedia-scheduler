import cron from "node-cron";
import { Post } from "../models/Post.js";
import { Account } from "../models/Account.js";
import zernio from "../config/zernio.js";
import { ActivityLog } from "../models/ActivityLog.js";

let isRunning = false;

export const initScheduler = ()=>{
    cron.schedule("* * * * *", async ()=>{
        if (isRunning) return;
        isRunning = true;
        try {
            const now = new Date();
            const postsToPublish = await Post.find({status: "scheduled", scheduledFor: {$lte: now}});

            for (const candidate of postsToPublish) {
                // Atomically claim the post so concurrent ticks/workers cannot publish it twice
                const post = await Post.findOneAndUpdate(
                    { _id: candidate._id, status: "scheduled" },
                    { status: "publishing" },
                    { returnDocument: "after" }
                );
                if (!post) continue;

                try {
                    const accounts = await Account.find({
                        user: post.user,
                        platform: {$in: post.platforms},
                        status: "connected",
                        zernioAccountId: {$exists: true}
                    })

                    if(accounts.length === 0){
                        console.warn(`No connected Zernio accounts found for post ${post._id} (platforms: ${post.platforms.join(", ")}). Marking post as failed.`);
                        post.status = "failed";
                        await post.save();
                        continue;
                    }
                    const zernioPlatforms = accounts.map((acc)=>({
                        platform: acc.platform as any,
                        accountId: acc.zernioAccountId!
                    }))

                    const payload = {
                        content: post.content,
                        publishNow: true,
                        ...(post.mediaUrl ? {mediaItems: [{type: post.mediaType || "image", url: post.mediaUrl}]} : {}),
                        platforms: zernioPlatforms,
                    }

                    console.log(`Publishing post ${post._id} to Zernio with media: ${post.mediaUrl || "none"}`)

                    const response = await zernio.posts.createPost({
                        body: payload
                    })

                    const publishedPost = (response.data as any)?.post || response.data;

                    if(!publishedPost){
                        throw new Error("Failed to get post object from Zernio response");
                    }

                    console.log(`Zernio post created: ${publishedPost._id || publishedPost.id}`);

                    post.status = "published";
                    await post.save();

                    await ActivityLog.create({
                        user: post.user,
                        actionType: "POST_PUBLISHED",
                        description: `Published post to ${accounts.map((a) => a.platform).join(", ")} `,
                        relatedPost: post._id,
                    })
                    
                } catch (err: any) {
                    const errorDetail = err?.response?.data?.message || err?.response?.data?.error || err?.message || err;
                    if (typeof errorDetail === "string" && errorDetail.includes("do not belong to this user")) {
                        console.error(`Failed to publish post ${post._id} : Account mismatch detected (${errorDetail}). The connected account in the database does not exist in Zernio. Please sync accounts in the Accounts page.`);
                    } else {
                        console.error(`Failed to publish post ${post._id} :`, errorDetail);
                    }
                    post.status = "failed";
                    await post.save();
                }
            }
            if(postsToPublish.length > 0){
                console.log(`Evaluated ${postsToPublish.length} posts at ${now.toISOString()}`);
            }
        } catch (error) {
            console.error("Error in scheduler:", error);
        } finally {
            isRunning = false;
        }
    })
     console.log("Scheduler service initialized.");
}