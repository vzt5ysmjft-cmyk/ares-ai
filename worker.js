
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

      const result = await env.AI.run(
        "@cf/zai-org/glm-4.7-flash",
        {
          messages: [
            {
              role: "system",
              content: "Ты ARES AI — персональный интеллектуальный помощник. Отвечай ясно, полезно и преимущественно на русском языке."
            },
            {
              role: "user",
              content: message
            }
          ]
        }
      );

      const reply =
  result.response ||
  result.choices?.[0]?.message?.content ||
  result.choices?.[0]?.text ||
  "Модель вернула ответ в неизвестном формате.";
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

