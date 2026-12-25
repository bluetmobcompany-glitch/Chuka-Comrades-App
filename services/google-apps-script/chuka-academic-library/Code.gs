/**
 * CHUKA ACADEMIC LIBRARY — YouTube Advanced Service
 *
 * Uses the enabled YouTube Advanced Google Service (YouTube v3).
 * No manually supplied YouTube API key and no UrlFetchApp calls.
 *
 * Web App:
 *   GET  /exec                         -> service health
 *   GET  /exec?action=search&q=...     -> search videos
 *   GET  /exec?action=details&id=...   -> video details
 *   POST /exec                         -> JSON { action, q, maxResults }
 *
 * Required appsscript.json:
 *   YouTube Advanced Service, version v3, serviceId youtube
 */

const CAL_CONFIG = {
  APP_NAME: "Chuka Academic Library",
  VERSION: "1.1.0",
  DEFAULT_RESULTS: 12,
  MAX_RESULTS: 25,
  CACHE_SECONDS: 300,
  REGION: "KE",
  LANGUAGE: "en",
  SAFE_SEARCH: "moderate"
};

/**
 * HTTP GET handler for the deployed Apps Script Web App.
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || "health").toLowerCase();

  if (action === "health" || action === "info") {
    return jsonOutput_({
      success: true,
      service: CAL_CONFIG.APP_NAME,
      version: CAL_CONFIG.VERSION,
      youtubeAdvancedService: true,
      message: "Chuka Academic Library YouTube service is online."
    });
  }

  if (action === "search") {
    return jsonOutput_(searchYouTube(params.q, {
      maxResults: params.maxResults,
      order: params.order
    }));
  }

  if (action === "details") {
    return jsonOutput_(getVideoDetails(params.id));
  }

  return jsonOutput_({
    success: false,
    error: "Unknown action. Use health, search, or details."
  });
}

/**
 * HTTP POST handler. Accepts JSON requests from server-side integrations.
 */
function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (error) {
    return jsonOutput_({ success: false, error: "Invalid JSON request." });
  }

  const action = String(body.action || "search").toLowerCase();

  if (action === "search") {
    return jsonOutput_(searchYouTube(body.q, {
      maxResults: body.maxResults,
      order: body.order
    }));
  }

  if (action === "details") {
    return jsonOutput_(getVideoDetails(body.id));
  }

  return jsonOutput_({
    success: false,
    error: "Unknown action. Use search or details."
  });
}

/**
 * Search YouTube videos.
 *
 * Example:
 * searchYouTube("electrical engineering lecture", { maxResults: 12 })
 */
function searchYouTube(query, options) {
  try {
    query = String(query || "").trim();
    if (query.length < 2) {
      return errorResponse_("Enter a search term of at least 2 characters.");
    }
    if (query.length > 180) {
      return errorResponse_("Search term is too long (maximum 180 characters).");
    }

    options = options || {};
    const requested = Number(options.maxResults || CAL_CONFIG.DEFAULT_RESULTS);
    const maxResults = Math.min(
      CAL_CONFIG.MAX_RESULTS,
      Math.max(1, Number.isFinite(requested) ? Math.floor(requested) : CAL_CONFIG.DEFAULT_RESULTS)
    );
    const order = ["relevance", "date", "viewCount", "rating"].indexOf(options.order) >= 0
      ? options.order
      : "relevance";

    const cache = CacheService.getScriptCache();
    const cacheKey = "calyt:" + Utilities.base64EncodeWebSafe(
      query.toLowerCase() + "|" + maxResults + "|" + order
    ).substring(0, 220);
    const cached = cache.get(cacheKey);

    if (cached) {
      const cachedResult = JSON.parse(cached);
      cachedResult.cached = true;
      return cachedResult;
    }

    // Uses the Advanced YouTube service enabled in appsscript.json.
    const response = YouTube.Search.list("snippet", {
      q: query,
      type: "video",
      maxResults: maxResults,
      order: order,
      regionCode: CAL_CONFIG.REGION,
      relevanceLanguage: CAL_CONFIG.LANGUAGE,
      safeSearch: CAL_CONFIG.SAFE_SEARCH,
      videoEmbeddable: "true",
      videoSyndicated: "true"
    });

    const videos = (response.items || []).map(function(item) {
      const snippet = item.snippet || {};
      const videoId = item.id && item.id.videoId;
      if (!videoId) return null;

      const thumbnails = snippet.thumbnails || {};
      return {
        videoId: videoId,
        title: snippet.title || "",
        description: snippet.description || "",
        channelTitle: snippet.channelTitle || "",
        channelId: snippet.channelId || "",
        publishedAt: snippet.publishedAt || "",
        thumbnails: {
          default: (thumbnails.default && thumbnails.default.url) || "",
          medium: (thumbnails.medium && thumbnails.medium.url) || "",
          high: (thumbnails.high && thumbnails.high.url) || ""
        },
        thumbnail:
          (thumbnails.high && thumbnails.high.url) ||
          (thumbnails.medium && thumbnails.medium.url) ||
          (thumbnails.default && thumbnails.default.url) || "",
        watchUrl: "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId),
        embedUrl: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(videoId),
        source: "YouTube"
      };
    }).filter(Boolean);

    const result = {
      success: true,
      query: query,
      totalResults: videos.length,
      videos: videos,
      cached: false,
      service: CAL_CONFIG.APP_NAME,
      version: CAL_CONFIG.VERSION
    };

    cache.put(cacheKey, JSON.stringify(result), CAL_CONFIG.CACHE_SECONDS);
    return result;

  } catch (error) {
    console.error("YouTube search error: " + error.message);
    return errorResponse_(
      "YouTube search failed. Check that the YouTube Advanced Service is enabled and authorized.",
      error.message
    );
  }
}

/**
 * Search videos using a Chuka unit's details.
 */
function searchUnitVideos(unitCode, unitName, year, semester) {
  const query = [
    unitCode,
    unitName,
    year,
    semester,
    "lecture tutorial"
  ].filter(Boolean).join(" ");

  return searchYouTube(query, { maxResults: 15 });
}

/**
 * Search by unit code.
 */
function searchByUnitCode(unitCode) {
  if (!unitCode) return errorResponse_("Unit code is required.");
  return searchYouTube(String(unitCode) + " university lecture", { maxResults: 15 });
}

/**
 * Search by academic topic.
 */
function searchByTopic(topic) {
  if (!topic) return errorResponse_("Topic is required.");
  return searchYouTube(String(topic) + " educational lecture", { maxResults: 15 });
}

/**
 * Get metadata for a single YouTube video.
 */
function getVideoDetails(videoId) {
  try {
    videoId = String(videoId || "").trim();
    if (!videoId) return errorResponse_("Video ID is required.");

    const response = YouTube.Videos.list("snippet,contentDetails,statistics,status", {
      id: videoId
    });

    if (!response.items || response.items.length === 0) {
      return errorResponse_("Video not found.");
    }

    const video = response.items[0];
    const snippet = video.snippet || {};
    const thumbnails = snippet.thumbnails || {};

    return {
      success: true,
      video: {
        videoId: video.id,
        title: snippet.title || "",
        description: snippet.description || "",
        channelTitle: snippet.channelTitle || "",
        channelId: snippet.channelId || "",
        publishedAt: snippet.publishedAt || "",
        duration: (video.contentDetails && video.contentDetails.duration) || "",
        viewCount: (video.statistics && video.statistics.viewCount) || "0",
        thumbnail:
          (thumbnails.high && thumbnails.high.url) ||
          (thumbnails.medium && thumbnails.medium.url) ||
          (thumbnails.default && thumbnails.default.url) || "",
        watchUrl: "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id),
        embedUrl: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.id),
        embeddable: !!(video.status && video.status.embeddable)
      }
    };
  } catch (error) {
    console.error("Video details error: " + error.message);
    return errorResponse_("Unable to retrieve video details.", error.message);
  }
}

/**
 * Standard JSON response for the Web App.
 */
function jsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function errorResponse_(message, details) {
  return {
    success: false,
    error: message,
    details: details || null,
    service: CAL_CONFIG.APP_NAME
  };
}

/**
 * Run from the Apps Script editor to test YouTube search.
 */
function testService() {
  const result = searchYouTube("electrical engineering lecture", { maxResults: 5 });
  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Test the EENG 342 unit-specific search.
 */
function testUnitSearch() {
  const result = searchUnitVideos(
    "EENG 342",
    "Electrical Machines II",
    "Year 3",
    "Semester 1"
  );
  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Test the Web App GET handler locally from the editor.
 */
function testWebHandler() {
  const result = doGet({
    parameter: {
      action: "search",
      q: "electrical engineering lecture",
      maxResults: "3"
    }
  });
  console.log(result.getContent());
  return result;
}
