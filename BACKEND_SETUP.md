# AI Creative Workflow — Backend setup

The project has a simple GitHub Pages-compatible front end and a Vercel serverless API in `api/generate.js`.

## Activate AI generation and live research

GitHub Pages only serves static files; it cannot run the private AI endpoint. Deploy this same repository to Vercel:

1. Sign in to Vercel and import `gaurrav-stack/ai-creative-workflow` from GitHub.
2. In the Vercel project, open **Settings → Environment Variables**.
3. Add `OPENAI_API_KEY` with your own OpenAI API key. Keep it private; never paste it into `index.html` or commit it to GitHub.
4. Optionally add `OPENAI_MODEL`. If omitted, the API uses `gpt-6.3-astra`.
5. Deploy the project. Use the Vercel deployment URL as the live app URL.

API usage is billed separately by the AI provider. Set usage limits/budget alerts in the API account before public sharing.

## What the backend does

- No reference: uses web search for current platform-relevant public trend signals, then writes one platform-specific video OR image prompt.
- Uploaded image: sends the image to the vision-capable model for visual analysis.
- Uploaded video: samples up to eight timestamped frames in the browser and sends those frames for visual analysis.
- Public social URL: passes the URL as context. A platform may block automated access to the actual video; upload the original file when exact frame-by-frame matching is important.

The video upload path samples visual frames only; it does not currently transcribe or analyse the video's audio track.
