# Social Media Scheduler

Full-stack AI-powered social media scheduling platform built with React, TypeScript, Express, MongoDB, and automated background job execution.

## Features

- **Authentication & Multi-User Isolation**: JWT authentication with `bcrypt` password hashing and per-user isolated social workspaces.
- **OAuth Social Connections**: Connect and sync Twitter/X, LinkedIn, Facebook Pages, and Instagram accounts via Zernio.
- **AI Content & Visual Studio**: Generate tailored captions, hashtags, CTAs, and commercial photography prompts with Google Gemini (`gemini-2.5-flash`), paired with a multi-provider AI image pipeline (Gemini, Hugging Face FLUX.1-schnell/SDXL, Pollinations, Together AI) and Cloudinary hosting.
- **Automated Post Scheduler**: Schedule text, image, or video posts across multiple platforms. A background `node-cron` worker checks due posts every minute, publishes them automatically, and records events in `ActivityLog`.
- **Dashboard & Queue Monitoring**: Live overview of scheduled/published counts, recent publish activity, and upcoming vs. published queues.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7, Axios
- **Backend**: Node.js, Express v5, TypeScript, `node-cron`, Multer, Cloudinary
- **Database**: MongoDB with Mongoose v9
- **AI & Integrations**: `@google/genai`, `@huggingface/inference`, `@zernio/node`

## Project Structure

```text
social-scheduler/
├── client/          # React + Vite frontend
└── server/          # Express + TypeScript backend & cron scheduler
```

## Local Setup

### 1. Backend (`server/`)

```bash
cd server
npm install
cp .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, ZERNIO_API_KEY, GEMINI_API_KEY, and optional image/Cloudinary keys
npm run server
```

### 2. Frontend (`client/`)

```bash
cd client
npm install
cp .env.example .env
# Set VITE_API_BASE_URL=http://localhost:3000
npm run dev
```
