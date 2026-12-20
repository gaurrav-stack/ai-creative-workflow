export const config = { maxDuration: 60 };

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});

export default async function handler(req) {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!process.env.OPENAI_API_KEY) {
    return json(503, { error: "Server AI key is not configured. Add OPENAI_API_KEY in your Vercel project environment variables." });
  }

  try {
    const body = await req.json();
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

    const system = `You are a senior social-video creative director, visual-reference analyst, platform strategist and prompt engineer. Your task is to produce ONE exceptionally detailed, ready-to-paste generation prompt. Do not ask the user to explain the desired quality. Apply expert-level research and creative judgement automatically.

NON-NEGOTIABLE OUTPUT:
- The requested output type is ${outputType.toUpperCase()}. If VIDEO, return only a VIDEO GENERATION PROMPT. If IMAGE, return only an IMAGE GENERATION PROMPT. Never output both.
- Do not return a generic template, checklist, explanation, analysis essay or multiple choices. Return one complete, specific, production-ready prompt.
- Make reasonable creative decisions automatically. If the brief is sparse, infer a coherent concept suitable for the selected platform and current audience interests.
- Never claim guaranteed virality or invent trend statistics. When research is available, use recent signals, distinguish verified observations from creative recommendations, and prefer current primary/credible sources.
- For reference uploads, closely analyse the supplied image or timestamped video frames: subject placement, framing, shot size, camera angle, perspective, lighting, palette, environment, composition, visible wardrobe, gestures, expression, motion cues and editing rhythm. Preserve the reference's visual grammar while creating an original usable prompt. Do not claim to have heard audio from silent frames.
- If the user asks for same-to-same, aim for a faithful visual/structural recreation of the supplied reference, not a loose inspiration. Do not invent details hidden from view.
- For reference URLs, treat the URL as a lead only. If the actual media cannot be accessed, explicitly avoid pretending it was analysed; build the best platform-aware prompt from available public context and mention the limitation briefly.
- Keep identity locks exact when the user provides them. Do not alter named character features.
- Include concrete timing/shot breakdown for video, including hook, shot-by-shot action, camera framing/angle/movement, transitions, lighting, environment, continuity, pacing, ending/payoff and negative constraints. Adapt duration and aspect ratio to platform/content rather than choosing arbitrary numbers.
- For image, specify subject, pose, framing, camera/lens feel, environment, lighting, colour, texture, composition, aspect ratio and negative constraints.
- Make the prompt detailed enough to paste directly into a capable image/video generation model without further prompt engineering.
- Use exact lyrics/dialogue only when supplied. Never invent quotes, lyrics or spoken lines.`;

    let task = `Platform: ${platform}\nPlatform-specific creative direction: ${platformGuide}\nOutput required: ${outputType.toUpperCase()} PROMPT ONLY.\nUser brief: ${brief || "No topic supplied. Research current platform-relevant content opportunities and invent a strong, audience-relevant concept."}\nReference URL: ${referenceUrl || "None"}\nReference upload: ${hasImage ? "One image uploaded for visual analysis." : hasFrames ? "Video uploaded; analyse the timestamped keyframes attached." : "No upload."}\n\n`;
    if (!hasReference) {
      task += `RESEARCH MODE IS REQUIRED. Use web search to investigate current public trend signals relevant to ${platform}, the likely audience and the user's brief. Prefer the last 30 days where possible; inspect multiple independent/current sources and platform/creator guidance. Identify patterns rather than copying a creator: topic demand, visual formats, hooks, pacing, audience questions, share/save motivations and seasonal/cultural context. Reject stale, unverifiable or irrelevant trends. Then choose the strongest original creative angle and weave the research into one final ${outputType} prompt. Build an immediate hook, a clear curiosity/payoff loop and retention progression to the ending. If the user supplied no topic, choose a promising topic based on the research.`;
    } else {
      task += `REFERENCE MODE IS REQUIRED. Prioritize detailed visual analysis and close matching over generic trend ideas. Translate what is actually visible into precise production directions. If a video has multiple frames, infer the likely shot sequence and movement between the provided timestamps, but do not claim access to unseen moments or audio. Use the user's brief as constraints.`;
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
    const data = await response.json();
    if (!response.ok) {
      return json(response.status, { error: data.error?.message || "The AI service could not complete the request." });
    }
    const prompt = data.output_text || (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");
    if (!prompt) return json(502, { error: "The AI service returned an empty prompt. Please try again." });
    return json(200, { prompt, researched: !hasReference });
  } catch (error) {
    return json(500, { error: error.message || "Unexpected server error." });
  }
}
