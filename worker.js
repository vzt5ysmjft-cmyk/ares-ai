export default {
  async fetch(request, env) {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    if (request.method === "GET") {
      return new Response(
        JSON.stringify({ status: "ARES AI online" }),
        {
          headers: {
            ...headers,
            "Content-Type": "application/json"
          }
        }
      );
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", {
        status: 405,
        headers
      });
    }

    try {
      const body = await request.json();
      const message = body.message || body.prompt;
      const memoryEnabled = body.memoryEnabled === true;
      const clientId = body.clientId;

      if (!message) {
        return new Response(
          JSON.stringify({ error: "Нет сообщения" }),
          {
            status: 400,
            headers: {
              ...headers,
              "Content-Type": "application/json"
            }
          }
        );
      }

      if (
        memoryEnabled &&
        (
          typeof clientId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,100}$/.test(clientId)
        )
      ) {
        return new Response(
          JSON.stringify({ error: "Некорректный ID памяти" }),
          {
            status: 400,
            headers: {
              ...headers,
              "Content-Type": "application/json"
            }
          }
        );
      }

      let history = [];

      if (memoryEnabled) {
        history = await env.ARES_MEMORY.get(
          `chat:${clientId}`,
          "json"
        ) || [];

        if (!Array.isArray(history)) {
          history = [];
        }
      }

      const messages = [
        {
          role: "system",
          content: "Ты ARES AI — персональный интеллектуальный помощник. Отвечай ясно, полезно и преимущественно на русском языке. Учитывай контекст предыдущих сообщений."
        },
        ...history,
        {
          role: "user",
          content: message
        }
      ];

      const result = await env.AI.run(
        "@cf/zai-org/glm-4.7-flash",
        { messages }
      );

      const reply =
        result.response ||
        result.choices?.[0]?.message?.content ||
        result.choices?.[0]?.text ||
        "Модель вернула ответ в неизвестном формате.";

      if (memoryEnabled) {
        const updatedHistory = [
          ...history,
          { role: "user", content: message },
          { role: "assistant", content: reply }
        ].slice(-12);

        await env.ARES_MEMORY.put(
          `chat:${clientId}`,
          JSON.stringify(updatedHistory),
          { expirationTtl: 2592000 }
        );
      }

      return new Response(
        JSON.stringify({ reply }),
        {
          headers: {
            ...headers,
            "Content-Type": "application/json"
          }
        }
      );

    } catch (error) {
      return new Response(
        JSON.stringify({
          error: error.message || "Ошибка сервера"
        }),
        {
          status: 500,
          headers: {
            ...headers,
            "Content-Type": "application/json"
          }
        }
      );
    }
  }
};
