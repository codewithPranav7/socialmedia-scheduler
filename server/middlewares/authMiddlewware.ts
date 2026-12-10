import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { User } from "../models/User.js";


export interface AuthRequest extends Request{
    user?: any;
}

export const protect = async (req: AuthRequest, res: Response, next: NextFunction) => {
    let token;
    if(req.headers.authorization && req.headers.authorization.startsWith("Bearer")){
        try {
            const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === "production" ? "" : "fallback_secret");
            if (!secret) {
                res.status(500).json({ message: "Server misconfiguration: JWT_SECRET is missing" });
                return;
            }
            token = req.headers.authorization.split(" ")[1];
            const decoded: any = jwt.verify(token, secret)
            req.user = await User.findById(decoded.id).select("-password")
            if(!req.user){
                res.status(401).json({ message: "Not authorized, user no longer exists" });
                return;
            }
            next()
        } catch (error: any) {
            res.status(401).json({ message: error?.message || "Not authorized, token failed"})
        }
    }else{
        res.status(401).json({ message: "Not authorized, no token" });
    }
}