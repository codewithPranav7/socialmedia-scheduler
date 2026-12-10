import { Request, Response } from "express";
import { User } from "../models/User.js";
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'

const getJwtSecret = (): string => {
    if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0) {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === "production") {
        throw new Error("JWT_SECRET environment variable must be configured in production");
    }
    return "fallback_secret";
};

const generateToken = (id: string)=>{
    return jwt.sign({id}, getJwtSecret(), {expiresIn: '30d'} );
}

// Register user
// POST /api/auth/register
export const registerUser = async (req:Request, res: Response): Promise<void> => {
    try {
        const { name, email, password } = req.body;
        if (!name || typeof name !== "string" || !name.trim()) {
            res.status(400).json({ message: "Name is required" });
            return;
        }
        if (!email || typeof email !== "string" || !email.trim()) {
            res.status(400).json({ message: "Valid email is required" });
            return;
        }
        if (!password || typeof password !== "string" || password.length < 6) {
            res.status(400).json({ message: "Password must be at least 6 characters" });
            return;
        }

        const normalizedEmail = email.trim().toLowerCase();
        const userExists = await User.findOne({email: normalizedEmail})
        if(userExists){
            res.status(400).json({message: "User already exists"})
            return;
        }
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const user = await User.create({name: name.trim(), email: normalizedEmail, password: hashedPassword});

        if(user){
            res.status(201).json({_id: user._id, name: user.name, email: user.email, token: generateToken(user._id.toString()) })
        }else{
            res.status(400).json({message: "Invalid user data"})
        }
    } catch (error: any) {
        res.status(500).json({message: error?.message || "Server error"})
    }
}

// Login user
// POST /api/auth/login
export const loginUser = async (req:Request, res: Response): Promise<void> => {
    try {
        const { email, password } = req.body;
        if (!email || typeof email !== "string" || !password || typeof password !== "string") {
            res.status(400).json({ message: "Email and password are required" });
            return;
        }

        const user = await User.findOne({email: email.trim().toLowerCase()})

        if(user && (await bcrypt.compare(password, user.password))){
            res.json({_id: user._id, name: user.name, email: user.email, token: generateToken(user._id.toString()) })
        }else{
            res.status(401).json({message: "Invalid email or password"})
        }
        
    } catch (error: any) {
        res.status(500).json({message: error?.message || "Server error"})
    }
}