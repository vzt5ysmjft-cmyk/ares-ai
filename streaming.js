/**
 * ARES AI — Workers AI OpenAI-compatible SSE decoder.
 *
 * Converts a streamed chat completion into the same message shape consumed by
 * the existing tool loop. Text is emitted only through onText; reasoning and
 * partial tool arguments are never exposed as user-visible text.
 */
export async function collectOpenAIEventStream(source, options = {}) {
  const stream = source?.body && typeof source.body.getReader === "function"
    ? source.body
    : source;
  if (!stream || typeof stream.getReader !== "function") {
    throw new TypeError("Expected a ReadableStream from Workers AI.");
  }

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason = null;
  let usage = null;
  let done = false;
  const toolCalls = new Map();

  const emitFrame = async frame => {
    const data = frame
      .split("\n")
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data || data === "[DONE]") {
      if (data === "[DONE]") done = true;
      return;
    }

    let payload;
    try { payload = JSON.parse(data); }
    catch { return; } // Ignore malformed/heartbeat frames, never leak them to UI.

    if (payload.usage && typeof payload.usage === "object") usage = payload.usage;
    const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
    if (!choice) return; // Workers AI may send empty choices as keep-alives.

    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta || {};
    const textDelta = typeof delta.content === "string" ? delta.content : "";
    if (textDelta) {
      content += textDelta;
      if (typeof options.onText === "function") await options.onText(textDelta);
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const fragment of delta.tool_calls) {
        const index = Number.isInteger(fragment.index) ? fragment.index : 0;
        const current = toolCalls.get(index) || {
          index, id: "", type: "function", function: { name: "", arguments: "" }
        };
        if (fragment.id) current.id += fragment.id;
        if (fragment.type) current.type = fragment.type;
        if (fragment.function?.name) current.function.name += fragment.function.name;
        if (typeof fragment.function?.arguments === "string") {
          current.function.arguments += fragment.function.arguments;
        }
        toolCalls.set(index, current);
      }
    }
  };

  const drainFrames = async final => {
    // A network chunk may end between CR and LF. Keep a trailing CR pending
    // until the next chunk so one CRLF pair cannot become two line breaks.
    const trailingCR = !final && buffer.endsWith("\r");
    const complete = trailingCR ? buffer.slice(0, -1) : buffer;
    buffer = complete.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      await emitFrame(frame);
    }
    if (final && buffer.trim()) {
      await emitFrame(buffer);
      buffer = "";
    } else if (trailingCR) {
      buffer += "\r";
    }
  };

  try {
    while (!done) {
      const part = await reader.read();
      if (part.done) break;
      buffer += decoder.decode(part.value, { stream: true });
      await drainFrames(false);
    }
    buffer += decoder.decode();
    await drainFrames(true);
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    throw error;
  } finally {
    reader.releaseLock();
  }

  const calls = [...toolCalls.values()]
    .sort((a, b) => a.index - b.index)
    .map(({ index, ...call }) => call);

  return {
    choices: [{
      message: {
        role: "assistant",
        content,
        ...(calls.length ? { tool_calls: calls } : {})
      },
      finish_reason: finishReason
    }],
    ...(usage ? { usage } : {})
  };
}

/** Encode one user-facing SSE event with real event and data line separators. */
export function encodeSSEEvent(type, data) {
  if (typeof type !== "string" || !/^[a-z][a-z0-9_-]*$/i.test(type)) throw new TypeError("Invalid SSE event type.");
  return "event: " + type + "\\ndata: " + JSON.stringify(data) + "\\n\\n";
}
