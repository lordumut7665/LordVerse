export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();

  const target = String(req.query.target || "").slice(0, 120);

  if (!target) {
    return res.status(400).json({ error: "target gerekli" });
  }

  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
    return res.status(200).json({
      disabled: true,
      comments: []
    });
  }

  try {
    const { kv } = await import("@vercel/kv");
    const key = "lv:comments:" + target;

    if (req.method === "GET") {
      const list = (await kv.get(key)) || [];

      return res.status(200).json({
        disabled: false,
        comments: list
      });
    }

    if (req.method === "POST") {
      const c = req.body?.comment;

      if (!c || typeof c.text !== "string" || !c.text.trim()) {
        return res.status(400).json({ error: "Yorum boş" });
      }

      const item = {
        id: c.id || String(Date.now()),
        name: String(c.name || "Misafir").slice(0, 60),
        email: String(c.email || "").slice(0, 120),
        avatar: String(c.avatar || "").slice(0, 800),
        text: c.text.trim().slice(0, 600),
        episode: c.episode ?? null,
        createdAt: Date.now()
      };

      let list = (await kv.get(key)) || [];
      list.unshift(item);
      list = list.slice(0, 200);

      await kv.set(key, list);

      return res.status(200).json({
        disabled: false,
        comments: list
      });
    }

    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
