import test from "node:test";
import assert from "node:assert/strict";
import { collectOpenAIEventStream } from "../streaming.js";

function byteStream(chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    }
  });
}

test("decodes text split across arbitrary network chunks and ignores keep-alives", async () => {
  const frames = [
    'data: {"choices":[{"delta":{"content":"Привет"}}]}\r\n\r\n',
    'data: {"choices":[]}\n\n',
    'data: {"choices":[{"delta":{"content":" мир"},"finish_reason":"stop"}]}\n\n',
    'data: [DONE]\n\n'
  ].join("");
  const chunks = [frames.slice(0, 17), frames.slice(17, 69), frames.slice(69)];
  const visible = [];
  const result = await collectOpenAIEventStream(byteStream(chunks), {
    onText: part => visible.push(part)
  });
  assert.equal(result.choices[0].message.content, "Привет мир");
  assert.deepEqual(visible, ["Привет", " мир"]);
  assert.equal(result.choices[0].finish_reason, "stop");
});

test("reassembles fragmented tool calls without treating arguments as answer text", async () => {
  const frames = [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_","type":"function","function":{"name":"web_","arguments":"{\\"q\\""}}]}}]}\n\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"1","function":{"name":"search","arguments":":\\"ARES\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
    'data: [DONE]\n\n'
  ];
  const visible = [];
  const result = await collectOpenAIEventStream(byteStream(frames), {
    onText: part => visible.push(part)
  });
  const call = result.choices[0].message.tool_calls[0];
  assert.equal(call.id, "call_1");
  assert.equal(call.function.name, "web_search");
  assert.equal(call.function.arguments, '{"q":"ARES"}');
  assert.deepEqual(visible, []);
});

test("retains usage-only tail frames", async () => {
  const stream = byteStream([
    'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
    'data: {"choices":[],"usage":{"total_tokens":12}}\n\n'
  ]);
  const result = await collectOpenAIEventStream(stream);
  assert.equal(result.choices[0].message.content, "ok");
  assert.equal(result.usage.total_tokens, 12);
});


test("handles CRLF pairs split between network chunks", async () => {
  const frame = 'data: {"choices":[{"delta":{"content":"stream"}}]}\r\n\r\n';
  const split = frame.indexOf("\r\n") + 1;
  const stream = byteStream([frame.slice(0, split), frame.slice(split)]);
  const result = await collectOpenAIEventStream(stream);
  assert.equal(result.choices[0].message.content, "stream");
});


test("preserves UTF-8 characters when a multibyte code point crosses byte chunks", async () => {
  const frame = 'data: {"choices":[{"delta":{"content":"Привет 🌌"}}]}\n\n';
  const bytes = new TextEncoder().encode(frame);
  const splitAt = bytes.findIndex((byte, index) => byte >= 0x80 && index > 0) + 1;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, splitAt));
      controller.enqueue(bytes.slice(splitAt, splitAt + 1));
      controller.enqueue(bytes.slice(splitAt + 1));
      controller.close();
    }
  });
  const result = await collectOpenAIEventStream(stream);
  assert.equal(result.choices[0].message.content, "Привет 🌌");
});

test("ignores malformed SSE frames without leaking payloads to visible text", async () => {
  const visible = [];
  const result = await collectOpenAIEventStream(byteStream([
    "event: ping\n",
    "data: not-json\n\n",
    'data: {"choices":[{"delta":{"content":"готово"}}]}\n\n',
    "data: [DONE]\n\n"
  ]), { onText: part => visible.push(part) });
  assert.equal(result.choices[0].message.content, "готово");
  assert.deepEqual(visible, ["готово"]);
});

test("encodes SSE events with actual line breaks and JSON-safe text", async () => {
  const { encodeSSEEvent } = await import("../streaming.js");
  assert.equal(encodeSSEEvent("delta", { text: "Привет 🌌" }), 'event: delta\ndata: {"text":"Привет 🌌"}\n\n');
  assert.equal(encodeSSEEvent("done", { documentName: "файл.pdf" }), 'event: done\ndata: {"documentName":"файл.pdf"}\n\n');
});


test("recalls relevant older exchanges while excluding the recent prompt window", async () => {
  const { selectRelevantConversationHistory } = await import("../conversation-context.js");
  const history = [
    { role: "user", content: "Обсудим проект ARES: непрерывный голосовой диалог и память" },
    { role: "assistant", content: "Мы решили сначала улучшить голосовой режим." },
    { role: "user", content: "Поговорим о погоде и поездке в Стокгольм" },
    { role: "assistant", content: "Можно проверить прогноз перед поездкой." },
    ...Array.from({ length: 24 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: "Свежая нейтральная реплика номер " + i
    }))
  ];
  const recalled = selectRelevantConversationHistory("Что мы решили про ARES и голосовой диалог?", history);
  assert.equal(recalled.length, 1);
  assert.match(recalled[0].user, /непрерывный голосовой диалог/);
  assert.match(recalled[0].assistant, /улучшить голосовой режим/);
});

test("does not recall unrelated history or one-word confirmations", async () => {
  const { selectRelevantConversationHistory } = await import("../conversation-context.js");
  const history = [
    { role: "user", content: "Обсудим проект ARES: непрерывный голосовой диалог" },
    { role: "assistant", content: "Сделаем режим по желанию пользователя." },
    ...Array.from({ length: 24 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: "Свежая нейтральная реплика номер " + i
    }))
  ];
  assert.deepEqual(selectRelevantConversationHistory("Погода в Стокгольме и прогноз", history), []);
  assert.deepEqual(selectRelevantConversationHistory("да", history), []);
});

test("keeps the most relevant older matches and returns them in chronological order", async () => {
  const { selectRelevantConversationHistory } = await import("../conversation-context.js");
  const history = [
    { role: "user", content: "Вопрос про ARES и облачную память" },
    { role: "assistant", content: "Для облачной памяти используется профиль." },
    { role: "user", content: "Вопрос про ARES и голосовой синтез" },
    { role: "assistant", content: "Голосовой синтез выполняет Piper." },
    ...Array.from({ length: 24 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: "Текущая переписка " + i
    }))
  ];
  const recalled = selectRelevantConversationHistory("Напомни про ARES облачную память и голосовой синтез", history);
  assert.equal(recalled.length, 2);
  assert.ok(recalled[0].index < recalled[1].index);
});


test("matches older Russian conversation despite grammatical word endings", async () => {
  const { selectRelevantConversationHistory } = await import("../conversation-context.js");
  const history = [
    { role: "user", content: "Обсуждали голосовой режим проекта ARES и сохранение памяти" },
    { role: "assistant", content: "Сделаем голосовой диалог непрерывным." },
    ...Array.from({ length: 24 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: "Нейтральное новое сообщение " + i
    }))
  ];
  const recalled = selectRelevantConversationHistory("Что решили по голосовому режиму проектов ARES?", history);
  assert.equal(recalled.length, 1);
  assert.match(recalled[0].assistant, /непрерывным/);
});


test("marks old temporary facts as stale but leaves stable preferences alone", async () => {
  const { formatMemoryFactsWithFreshness } = await import("../conversation-context.js");
  const now = Date.parse("2026-12-27T00:00:00.000Z");
  const facts = [
    "[Временно, дата: 2026-09-01] Текущая рабочая ситуация",
    "[Постоянное] Предпочитает русский язык"
  ];
  const records = [
    { fact: facts[0], lastConfirmedAt: "2026-09-01T00:00:00.000Z" },
    { fact: facts[1], lastConfirmedAt: "2026-09-01T00:00:00.000Z" }
  ];
  const formatted = formatMemoryFactsWithFreshness(facts, records, now);
  assert.match(formatted, /актуальность требует проверки/);
  assert.doesNotMatch(formatted, /Предпочитает русский язык.*актуальность требует проверки/);
});

test("does not assume legacy temporary facts are current when confirmation date is unknown", async () => {
  const { formatMemoryFactsWithFreshness } = await import("../conversation-context.js");
  const fact = "[Временно] Текущая рабочая задача";
  const formatted = formatMemoryFactsWithFreshness([fact], [], Date.parse("2026-12-27T00:00:00.000Z"));
  assert.match(formatted, /дата последнего подтверждения неизвестна/);
});

test("formats memory facts as separate readable lines", async () => {
  const { formatMemoryFactsWithFreshness } = await import("../conversation-context.js");
  const formatted = formatMemoryFactsWithFreshness(["[Постоянное] Первый факт", "[Постоянное] Второй факт"], [], Date.parse("2026-12-27T00:00:00.000Z"));
  assert.equal(formatted.split("\n").length, 2);
  assert.match(formatted, /1\. \[Постоянное\] Первый факт\n2\. \[Постоянное\] Второй факт/);
});

test("reconfirming a remembered fact refreshes its date but preserves its original first-seen date", async () => {
  const { refreshMemoryFactConfirmation } = await import("../conversation-context.js");
  const original = {
    fact: "[Временно] Текущая рабочая задача",
    source: "explicit_user_remember_command",
    firstSeenAt: "2026-01-01T00:00:00.000Z",
    lastConfirmedAt: "2026-01-01T00:00:00.000Z",
    evidence: "Старое подтверждение",
    kind: "Временно"
  };
  const updated = refreshMemoryFactConfirmation(
    "[Временно] Текущая рабочая задача",
    [original],
    "Пользователь подтвердил задачу повторно",
    "2026-12-27T00:00:00.000Z"
  );
  assert.equal(updated.length, 1);
  assert.equal(updated[0].firstSeenAt, original.firstSeenAt);
  assert.equal(updated[0].lastConfirmedAt, "2026-12-27T00:00:00.000Z");
  assert.equal(updated[0].evidence, "Пользователь подтвердил задачу повторно");
});

test("reconfirming a fact with different casing and punctuation updates its existing record", async () => {
  const { refreshMemoryFactConfirmation } = await import("../conversation-context.js");
  const updated = refreshMemoryFactConfirmation(
    "ГОЛОСОВОЙ РЕЖИМ ПРОЕКТА!",
    [{ fact: "Голосовой режим проекта", firstSeenAt: "2026-01-01", lastConfirmedAt: "2026-01-01" }],
    "Повторное подтверждение",
    "2026-12-27T00:00:00.000Z"
  );
  assert.equal(updated.length, 1);
  assert.equal(updated[0].lastConfirmedAt, "2026-12-27T00:00:00.000Z");
});
