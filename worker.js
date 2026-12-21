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
        { headers: { ...headers, "Content-Type": "application/json" } }
      );
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers });
    }

    try {
      const body = await request.json();
      const message = body.message || body.prompt;

      if (!message) {
        return new Response(
          JSON.stringify({ error: "Нет сообщения" }),
          { status: 400, headers: { ...headers, "Content-Type": "application/json" } }
        );
      }

      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: "Ты ARES AI — персональный интеллектуальный помощник. Отвечай ясно, полезно и преимущественно на русском языке."
              }]
            },
            contents: [{ parts: [{ text: message }] }]
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        return new Response(
          JSON.stringify({ error: data.error?.message || "Ошибка Gemini" }),
          { status : 500, headers: { ...headers, "Content-Type": "application/json" } }
        );
      }

      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || "Не удалось получить ответ.";

      return new Response(JSON.stringify({ reply }), {
        headers: { ...headers, "Content-Type": "application/json" }
      });

    } catch (error) {
      return new Response(
        JSON.stringify({ error: "Ошибка сервера" }),
        { status: 500, headers: { ...headers, "Content-Type": "application/json" } }
      );
    }
  }
};

