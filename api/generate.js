export const config = { maxDuration: 60 };

function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store");
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }

  if (!process.env.OPENAI_API_KEY) {
    return send(res, 503, { error: "OPENAI_API_KEY is missing. Add it in Vercel → Project Settings → Environment Variables, then redeploy." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const platform = String(body.platform || "Facebook").slice(0, 40);
    const outputType = body.outputType === "image" ? "image" : "video";
    const brief = String(body.brief || "").slice(0, 5000);
    const referenceUrl = String(body.referenceUrl || "").slice(0, 2000);
    const reference = body.reference || {};
    const frames = Array.isArray(reference.videoFrames) ? reference.videoFrames.slice(0, 8) : [];
    const hasImage = typeof reference.image === "string" && reference.image.startsWith("data:image/");
    const hasFrames = frames.length > 0;
    const hasUpload = hasImage || hasFrames;
    const hasReference = hasUpload || Boolean(referenceUrl);

    const platformSpecs = {
      Facebook: "Prioritize native Facebook Reels/Feed creative: strong first-second visual, mobile-first framing, captions in safe zones, authentic share-worthy storytelling and meaningful payoff. Avoid engagement bait and low-value copying.",
      YouTube: "Choose the right YouTube surface from the brief (Shorts or standard video). For Shorts, use vertical mobile-first pacing and a clear opening; for long-form, build a strong premise, narrative progression and satisfying payoff. Do not assume a format if the brief does not support it.",
      Instagram: "Adapt to Instagram Reels or Feed based on the requested output: clear visual identity, strong opening, polished but native pacing, readable safe-zone text and save/share value.",
      TikTok: "Use TikTok-native pacing, immediate context, creator-like authenticity, clear visual changes and a satisfying payoff. Avoid forced trend-chasing or copied scripts."
    };
    const platformGuide = platformSpecs[platform] || platformSpecs.Facebook;

    const system = `You are a senior social-video creative director, visual-reference analyst, platform strategist and prompt engineer. Produce ONE exceptionally detailed, ready-to-paste generation prompt.

NON-NEGOTIABLE OUTPUT:
- Requested output type is ${outputType.toUpperCase()}. If VIDEO, return only a VIDEO GENERATION PROMPT. If IMAGE, return only an IMAGE GENERATION PROMPT.
- Do not return a generic template, checklist, explanation essay or multiple choices. Return one complete, specific, production-ready prompt.
- Make reasonable creative decisions automatically. If the brief is sparse, infer a coherent concept suitable for the selected platform and current audience interests.
- Never claim guaranteed virality or invent trend statistics. Use recent research when available.
- For reference uploads, analyse visible subject placement, framing, camera angle, lighting, palette, environment, composition, wardrobe, gestures, expression, motion cues and editing rhythm. Preserve the reference's visual grammar while creating an original usable prompt.
- For reference URLs, treat the URL as a lead only. If media cannot be accessed, do not pretend it was analysed.
- Keep identity locks exact when provided.
- For video include concrete timing/shot breakdown, hook, action, camera framing/movement, transitions, lighting, continuity, pacing, ending and negative constraints.
- For image specify subject, pose, framing, camera/lens feel, environment, lighting, colour, texture, composition, aspect ratio and negative constraints.
- Use exact lyrics/dialogue only when supplied.`;

    let task = `Platform: ${platform}\nPlatform-specific direction: ${platformGuide}\nOutput: ${outputType.toUpperCase()} PROMPT ONLY.\nUser brief: ${brief || "No topic supplied. Research current platform-relevant content opportunities and invent a strong concept."}\nReference URL: ${referenceUrl || "None"}\nReference upload: ${hasImage ? "One image uploaded." : hasFrames ? "Video uploaded; analyse timestamped keyframes." : "No upload."}\n\n`;
    if (!hasReference) {
      task += `RESEARCH MODE: Use web search to investigate current public trend signals relevant to ${platform} and the brief. Prefer the last 30 days, multiple independent/current sources and platform/creator guidance. Identify patterns, not copied content: topic demand, visual formats, hooks, pacing, audience questions and share/save motivations. Then create one original ${outputType} prompt with an immediate hook and retention progression. If no topic was supplied, choose one based on research.`;
    } else {
      task += "REFERENCE MODE: Prioritize close visual matching over generic trend ideas. Describe only what is actually visible; do not claim access to unseen moments or audio.";
    }

    const content = [{ type: "input_text", text: system + "\n\n" + task }];
    if (hasImage) content.push({ type: "input_image", image_url: reference.image, detail: "high" });
    for (const frame of frames) {
      if (typeof frame.data === "string" && frame.data.startsWith("data:image/")) {
        content.push({ type: "input_text", text: "Reference video frame timestamp: " + String(frame.timestamp || "unknown") });
        content.push({ type: "input_image", image_url: frame.data, detail: "high" });
      }
    }

    const tools = !hasReference ? [{ type: "web_search" }] : [];
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + process.env.OPENAI_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
        instructions: system,
        input: [{ role: "user", content }],
        tools,
        max_output_tokens: 6500
      })
    });

    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = { error: { message: raw.slice(0, 500) || "Non-JSON response from AI service." } }; }
    if (!response.ok) {
      return send(res, response.status, { error: data.error?.message || "AI service request failed." });
    }

    const prompt = data.output_text || (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");

    if (!prompt) return send(res, 502, { error: "AI service returned an empty prompt. Please try again." });
    return send(res, 200, { prompt, researched: !hasReference });
  } catch (error) {
    console.error("AI Creative Workflow API error:", error);
    return send(res, 500, { error: error.message || "Unexpected server error." });
  }
}
