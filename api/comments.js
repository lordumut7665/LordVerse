export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  const endpoint = process.env.APPWRITE_ENDPOINT || "https://cloud.appwrite.io/v1";
  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;
  const collectionId = process.env.APPWRITE_COMMENTS_COLLECTION_ID;

  if (!projectId || !apiKey || !databaseId || !collectionId) {
    return res.status(200).json({ disabled: true, comments: [] });
  }

  const target = String(req.query.target || "").slice(0, 120);
  if (!target) return res.status(400).json({ error: "target gerekli" });

  const headers = {
    "X-Appwrite-Project": projectId,
    "X-Appwrite-Key": apiKey,
    "Content-Type": "application/json"
  };

  try {
    if (req.method === "GET") {
      const query = encodeURIComponent(`equal("target", "${target}")`);
      const url = `${endpoint}/databases/${databaseId}/collections/${collectionId}/documents?queries[]=${query}&orderDesc[]=${encodeURIComponent("$createdAt")}`;
      const r = await fetch(url, { headers });
      const json = await r.json();
      if (json.errors) throw new Error(json.message || "Appwrite error");

      const comments = (json.documents || []).map(d => ({
        id: d.$id,
        name: d.userName || "Misafir",
        email: "",
        avatar: d.userAvatar || "",
        text: d.text || "",
        episode: d.episode ?? null,
        createdAt: new Date(d.$createdAt).getTime()
      }));

      return res.status(200).json({ disabled: false, comments });
    }

    if (req.method === "POST") {
      const c = req.body?.comment;
      if (!c || typeof c.text !== "string" || !c.text.trim()) {
        return res.status(400).json({ error: "Yorum boş" });
      }

      const r = await fetch(`${endpoint}/databases/${databaseId}/collections/${collectionId}/documents`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          documentId: "unique()",
          data: {
            target,
            userId: String(c.userId || "").slice(0, 60),
            userName: String(c.name || "Misafir").slice(0, 60),
            userAvatar: String(c.avatar || "").slice(0, 800),
            text: c.text.trim().slice(0, 1000),
            episode: c.episode ?? null
          }
        })
      });
      const json = await r.json();
      if (json.errors) throw new Error(json.message || "Appwrite error");
      return res.status(200).json({ disabled: false, id: json.$id });
    }

    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
