const STOP_WORDS = new Set([
  "это","как","что","для","или","при","про","его","ее","они","мы","вы","мне","меня","моя","мой","мои",
  "уже","ещё","еще","там","тут","вот","был","была","были","есть","будет","тогда","когда","почему",
  "the","and","for","with","that","this","from","have","were","was"
]);

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[«»„“”"']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Finds a few older user/assistant exchanges that overlap with the current
 * question. Recent turns remain in the main prompt; this only recalls older
 * material and labels it as historical evidence, not current state.
 */
export function selectRelevantConversationHistory(query, history, recentLimit = 24, maxPairs = 4) {
  if (!Array.isArray(history) || history.length <= recentLimit) return [];
  const terms = [...new Set(normalize(query).split(" ").filter(term => term.length > 2 && !STOP_WORDS.has(term)))];
  if (terms.length < 2) return [];
  const cutoff = Math.max(0, history.length - recentLimit);
  const candidates = [];
  for (let index = 0; index < cutoff; index++) {
    const item = history[index];
    if (!item || item.role !== "user" || typeof item.content !== "string") continue;
    const words = new Set(normalize(item.content).split(" "));
    const overlap = terms.reduce((sum, term) => sum + (words.has(term) ? (term.length >= 7 ? 3 : 2) : 0), 0);
    if (overlap < 3) continue;
    candidates.push({ index, score: overlap + index / Math.max(1, cutoff) });
  }
  candidates.sort((a, b) => b.score - a.score || b.index - a.index);
  const selected = [];
  const used = new Set();
  for (const candidate of candidates) {
    if (selected.length >= maxPairs) break;
    const userIndex = candidate.index;
    const assistantIndex = userIndex + 1 < cutoff && history[userIndex + 1]?.role === "assistant" ? userIndex + 1 : -1;
    if (used.has(userIndex) || (assistantIndex >= 0 && used.has(assistantIndex))) continue;
    used.add(userIndex);
    if (assistantIndex >= 0) used.add(assistantIndex);
    selected.push({
      index: userIndex,
      score: candidate.score,
      user: String(history[userIndex].content).slice(0, 900),
      assistant: assistantIndex >= 0 ? String(history[assistantIndex].content || "").slice(0, 900) : ""
    });
  }
  return selected.sort((a, b) => a.index - b.index);
}
