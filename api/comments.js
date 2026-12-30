
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const endpoint = (
    process.env.APPWRITE_ENDPOINT ||
    "https://fra.cloud.appwrite.io/v1"
  ).replace(/\/$/, "");

  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;
  const tableId = process.env.APPWRITE_COMMENTS_COLLECTION_ID;

  if (!projectId || !apiKey || !databaseId || !tableId) {
    return res.status(500).json({
      error: "Appwrite ayarları eksik."
    });
  }

  const target = String(req.query.target || "").slice(0, 120);

  if (!target) {
    return res.status(400).json({
      error: "target gerekli"
    });
  }

  const headers = {
    "X-Appwrite-Project": projectId,
    "X-Appwrite-Key": apiKey,
    "Content-Type": "application/json"
  };

  const baseUrl =
    `${endpoint}/tablesdb/${databaseId}/tables/${tableId}/rows`;

  try {
    if (req.method === "GET") {
      const rawAnimeId = target.split(":")[0];

      async function getRows(value) {
        const queries = [
          JSON.stringify({
            method: "equal",
            attribute: "animeId",
            values: [value]
          }),
          JSON.stringify({
            method: "orderDesc",
            attribute: "$createdAt"
          }),
          JSON.stringify({
            method: "limit",
            values: [100]
          })
        ];

        const params = queries
          .map(q => `queries[]=${encodeURIComponent(q)}`)
          .join("&");

        const response = await fetch(`${baseUrl}?${params}`, {
          headers
        });

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.message || "Yorumlar alınamadı.");
        }

        return result.rows || [];
      }

      const [newRows, oldRows] = await Promise.all([
        getRows(target),
        rawAnimeId !== target
          ? getRows(rawAnimeId)
          : Promise.resolve([])
      ]);

      const uniqueRows = [
        ...new Map(
          [...newRows, ...oldRows].map(row => [row.$id, row])
        ).values()
      ];

      const comments = uniqueRows.map(d => ({
        id: d.$id,
        userId: d.userId || "",
        name: d.userName || "Misafir",
        email: "",
        avatar: "",
        text: d.Text || "",
        episode: d.episodeId === "anime"
          ? null
          : d.episodeId,
        createdAt: new Date(d.$createdAt).getTime()
      }));

      return res.status(200).json({
        disabled: false,
        comments
      });
    }

    if (req.method === "POST") {
      const c = req.body?.comment;

      if (!c || typeof c.text !== "string" || !c.text.trim()) {
        return res.status(400).json({
          error: "Yorum boş"
        });
      }

      const data = {
        animeId: target,
        animeTitle: String(c.animeTitle || "Anime").slice(0, 255),
        userId: String(c.userId || "").slice(0, 255),
        userName: String(c.name || "Misafir").slice(0, 255),
        Text: c.text.trim().slice(0, 1000),
        episodeId: c.episode == null
          ? "anime"
          : String(c.episode).slice(0, 255)
      };

      const response = await fetch(baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          rowId: "unique()",
          data
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Yorum kaydedilemedi.");
      }

      return res.status(200).json({
        disabled: false,
        id: result.$id,
        success: true
      });
    }

    return res.status(405).json({
      error: "Desteklenmeyen method"
    });

  } catch (error) {
    return res.status(500).json({
      error: error.message || "Bir hata oluştu."
    });
  }
}
