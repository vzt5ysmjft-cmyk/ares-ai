
export default {
  async fetch(request, env) {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          ...headers,
          "Content-Type": "application/json"
        }
      });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    if (request.method === "GET") {
      return json({ status: "ARES AI online" });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    try {
      const body = await request.json();
      const message = body.message || body.prompt;
      const memoryEnabled = body.memoryEnabled === true;
      const clientId = body.clientId;

      if (typeof message !== "string" || !message.trim()) {
        return json({ error: "Нет сообщения" }, 400);
      }

      if (
        memoryEnabled &&
        (
          typeof clientId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,100}$/.test(clientId)
        )
      ) {
        return json({ error: "Некорректный ID памяти" }, 400);
      }

      let history = [];

      if (memoryEnabled) {
        const saved = await env.ARES_MEMORY.get(
          `chat:${clientId}`,
          "json"
        );

        if (Array.isArray(saved)) {
          history = saved.filter(item =>
            item &&
            ["user", "assistant"].includes(item.role) &&
            typeof item.content === "string"
          );
        }
      }

      const messages = [
        {
          role: "system",
          content:
            "Ты ARES AI — персональный интеллектуальный помощник Агвана. " +
            "Отвечай преимущественно на русском языке. " +
            "Используй переданную историю сообщений для понимания контекста. " +
            "Не утверждай, что помнишь факты, которых нет в истории. " +
            "Если пользователь сообщает важную информацию, учитывай её в дальнейших ответах."
        },
        ...history,
        {
          role: "user",
          content: message.trim()
        }
      ];

      const result = await env.AI.run(
        "@cf/zai-org/glm-4.7-flash",
        { messages }
      );

      const reply =
        result.response ||
        result.choices?.[0]?.message?.content ||
        result.choices?.[0]?.text;

      if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("Модель не вернула текстовый ответ");
      }

      if (memoryEnabled) {
        const updatedHistory = [
          ...history,
          { role: "user", content: message.trim() },
          { role: "assistant", content: reply }
        ].slice(-30);

        await env.ARES_MEMORY.put(
          `chat:${clientId}`,
          JSON.stringify(updatedHistory),
          { expirationTtl: 2592000 }
        );
      }

      return json({ reply });

    } catch (error) {
      return json({
        error: error.message || "Ошибка сервера"
      }, 500);
    }
  }
};
