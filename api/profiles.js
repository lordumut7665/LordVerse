
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Appwrite-JWT"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const endpoint = (
    process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1"
  ).replace(/\/$/, "");

  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;

  const tableId =
    process.env.APPWRITE_PROFILES_COLLECTION_ID ||
    "6b352d14002bfe75366d";

  if (!projectId || !apiKey || !databaseId) {
    return res.status(500).json({
      error: "Appwrite ayarları eksik."
    });
  }

  const baseUrl =
    `${endpoint}/tablesdb/${databaseId}/tables/${tableId}/rows`;

  const headers = {
    "X-Appwrite-Project": projectId,
    "X-Appwrite-Key": apiKey,
    "Content-Type": "application/json"
  };

  try {
    // Herkese açık profil görüntüleme
    if (req.method === "GET") {
      const userId = String(req.query.userId || "").slice(0, 36);

      if (!userId) {
        return res.status(400).json({
          error: "userId gerekli."
        });
      }

      const response = await fetch(
        `${baseUrl}/${encodeURIComponent(userId)}`,
        { headers }
      );

      if (response.status === 404) {
        return res.status(200).json({
          profile: null
        });
      }

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Profil alınamadı."
        );
      }

      // Kullanıcının yalnızca herkese açık kütüphane verisini al.
      const prefsResponse = await fetch(
        `${endpoint}/users/${encodeURIComponent(userId)}/prefs`,
        { headers }
      );

      let library = {
        watched: [],
        favorites: []
      };

      if (prefsResponse.ok) {
        const prefs = await prefsResponse.json();
        const savedLibrary = prefs.lordverseLibrary || {};

        const cleanItems = (items) => {
          if (!Array.isArray(items)) return [];

          return items
            .slice(0, 500)
            .map((item) => ({
              id: String(item?.id || "").slice(0, 200),
              slug: String(item?.slug || "").slice(0, 300),
              title: String(item?.title || "Anime").slice(0, 200),
              poster: String(item?.poster || "").slice(0, 2000)
            }))
            .filter((item) => item.id || item.slug || item.title);
        };

        library = {
          watched: cleanItems(savedLibrary.watched),
          favorites: cleanItems(savedLibrary.favorites)
        };
      }

      return res.status(200).json({
        profile: {
          userId: result.userId || userId,
          userName: result.userName || "Kullanıcı",
          bio: result.bio || "",
          avatar: result.avatar || "",
          library
        }
      });
    }

    // Profil düzenleme: oturum JWT'sini doğrula
    if (req.method === "POST") {
      const jwt = req.headers["x-appwrite-jwt"];

      if (!jwt) {
        return res.status(401).json({
          error: "Giriş yapmalısın."
        });
      }

      const authResponse = await fetch(`${endpoint}/account`, {
        headers: {
          "X-Appwrite-Project": projectId,
          "X-Appwrite-JWT": jwt
        }
      });

      if (!authResponse.ok) {
        return res.status(401).json({
          error: "Oturum doğrulanamadı."
        });
      }

      const user = await authResponse.json();
      const body = req.body || {};

      const profile = {
        userId: user.$id,
        userName: String(body.userName || user.name || "Kullanıcı")
          .trim()
          .slice(0, 30),
        bio: String(body.bio || "").trim().slice(0, 250),
        avatar: String(body.avatar || "").trim().slice(0, 2000)
      };

      if (profile.userName.length < 3) {
        return res.status(400).json({
          error: "Kullanıcı adı en az 3 karakter olmalı."
        });
      }

      const rowUrl = `${baseUrl}/${encodeURIComponent(user.$id)}`;

      const existingResponse = await fetch(rowUrl, { headers });

      let saveResponse;

      if (existingResponse.ok) {
        saveResponse = await fetch(rowUrl, {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            data: profile
          })
        });
      } else if (existingResponse.status === 404) {
        saveResponse = await fetch(baseUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            rowId: user.$id,
            data: profile
          })
        });
      } else {
        const errorData = await existingResponse.json();

        throw new Error(
          errorData.message || "Profil kontrol edilemedi."
        );
      }

      const saved = await saveResponse.json();

      if (!saveResponse.ok) {
        throw new Error(
          saved.message || "Profil kaydedilemedi."
        );
      }

      return res.status(200).json({
        success: true,
        profile
      });
    }

    return res.status(405).json({
      error: "Desteklenmeyen işlem."
    });

  } catch (error) {
    return res.status(500).json({
      error: error.message || "Bir hata oluştu."
    });
  }
}
