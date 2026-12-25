/**
 * Chuka Academic Library — YouTube Search Service
 *
 * Configure Script Property:
 *   YOUTUBE_API_KEY = YouTube Data API v3 key
 *
 * Deploy as a Web App. Execute as: Me.
 * Access: Anyone (requests should be proxied through the Supabase Edge Function).
 */

const CONFIG = {
  API_KEY_PROPERTY: "YOUTUBE_API_KEY",
  CACHE_SECONDS: 300,
  DEFAULT_RESULTS: 12,
  MAX_RESULTS: 25
};

function doGet() {
  return jsonOutput_({
    ok: true,
    service: "chuka-academic-library-youtube",
    version: "1.0.0"
  });
}

function doPost(e) {
  let params = {};
  try {
    params = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (_) {
    return jsonOutput_({ ok: false, error: "Invalid JSON request." });
  }

  if (!isAuthorized_(params.token)) {
    return jsonOutput_({ ok: false, error: "Unauthorized request." });
  }

  const action = String(params.action || "").toLowerCase();
  if (action !== "search") {
    return jsonOutput_({ ok: false, error: "Unsupported action." });
  }

  const query = String(params.q || "").trim();
  if (query.length < 2) {
    return jsonOutput_({ ok: false, error: "Enter a search term of at least 2 characters." });
  }
  if (query.length > 180) {
    return jsonOutput_({ ok: false, error: "Search term is too long." });
  }

  const requested = Number(params.maxResults || CONFIG.DEFAULT_RESULTS);
  const maxResults = Math.min(
    CONFIG.MAX_RESULTS,
    Math.max(1, Number.isFinite(requested) ? Math.floor(requested) : CONFIG.DEFAULT_RESULTS)
  );

  try {
    const results = searchYouTube_(query, maxResults);
    return jsonOutput_({
      ok: true,
      query: query,
      count: results.length,
      results: results
    });
  } catch (error) {
    console.error("YouTube search failed: " + error.message);
    return jsonOutput_({
      ok: false,
      error: error.publicMessage || "YouTube search is temporarily unavailable."
    });
  }
}

function isAuthorized_(providedToken) {
  const expectedToken = PropertiesService.getScriptProperties()
    .getProperty("SERVICE_TOKEN");
  if (!expectedToken || !providedToken) return false;

  const a = String(expectedToken);
  const b = String(providedToken);
  if (a.length !== b.length) return false;

  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function searchYouTube_(query, maxResults) {
  const cache = CacheService.getScriptCache();
  const cacheKey = "yt:" + Utilities.base64EncodeWebSafe(
    query.toLowerCase() + "|" + maxResults
  );
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const apiKey = PropertiesService.getScriptProperties()
    .getProperty(CONFIG.API_KEY_PROPERTY);
  if (!apiKey) {
    const missing = new Error("Missing YouTube API configuration.");
    missing.publicMessage = "The YouTube search service has not been configured yet.";
    throw missing;
  }

  const params = {
    key: apiKey,
    part: "snippet",
    q: query,
    type: "video",
    maxResults: maxResults,
    order: "relevance",
    safeSearch: "moderate",
    regionCode: "KE",
    relevanceLanguage: "en",
    videoEmbeddable: "true"
  };

  const queryString = Object.keys(params)
    .map(function (key) {
      return encodeURIComponent(key) + "=" + encodeURIComponent(params[key]);
    })
    .join("&");

  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/youtube/v3/search?" + queryString,
    { muteHttpExceptions: true }
  );

  const status = response.getResponseCode();
  const body = JSON.parse(response.getContentText() || "{}");

  if (status !== 200) {
    console.error("YouTube API response " + status + ": " +
      JSON.stringify(body.error || {}));
    const apiError = new Error("YouTube API request failed.");
    apiError.publicMessage = status === 403
      ? "YouTube search quota or API access is unavailable. Please try again later."
      : "YouTube could not complete the search. Please try again.";
    throw apiError;
  }

  const results = (body.items || []).map(function (item) {
    const snippet = item.snippet || {};
    const videoId = item.id && item.id.videoId;
    if (!videoId) return null;

    return {
      videoId: videoId,
      title: snippet.title || "",
      description: snippet.description || "",
      channelId: snippet.channelId || "",
      channelTitle: snippet.channelTitle || "",
      publishedAt: snippet.publishedAt || "",
      thumbnail: (snippet.thumbnails && (
        (snippet.thumbnails.medium && snippet.thumbnails.medium.url) ||
        (snippet.thumbnails.high && snippet.thumbnails.high.url) ||
        (snippet.thumbnails.default && snippet.thumbnails.default.url)
      )) || "",
      watchUrl: "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId),
      embedUrl: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(videoId)
    };
  }).filter(Boolean);

  cache.put(cacheKey, JSON.stringify(results), CONFIG.CACHE_SECONDS);
  return results;
}

function jsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run once from the Apps Script editor to verify the project is valid.
 * Does not expose or log the API key.
 */
function testService() {
  const key = PropertiesService.getScriptProperties()
    .getProperty(CONFIG.API_KEY_PROPERTY);
  if (!key) throw new Error("Add YOUTUBE_API_KEY in Project Settings > Script Properties.");
  const results = searchYouTube_("electrical engineering lecture", 3);
  console.log("YouTube service test passed. Results: " + results.length);
}
