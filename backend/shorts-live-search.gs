/**
 * ═══════════════════════════════════════════════════════════════════════════
 * shorts-bench 실시간 YouTube 쇼츠 검색 — Google Apps Script 웹 앱 (0원)
 * ═══════════════════════════════════════════════════════════════════════════
 * 브라우저가 이 웹 앱(/exec)에 키워드·카테고리만 보내면,
 * Apps Script 고급 서비스 `YouTube`(YouTube Data API v3)로
 * 실제 한국어 쇼츠를 "조회수 높은 순(order=viewCount)"으로 검색하고
 * 조회수 내림차순으로 정렬해 JSON으로 돌려줍니다.
 *
 * API 키는 어디에도 없습니다 — Apps Script 계정 권한(고급 서비스)으로만 호출합니다.
 *
 * ■ 준비 (1회)
 *   1) https://script.google.com → 새 프로젝트 → 이름: shorts-live-search
 *   2) 이 파일 전체를 Code.gs 에 붙여넣기
 *   3) 좌측 [서비스] (+) → "YouTube Data API v3" 추가 (식별자: YouTube)
 *   4) 배포 → 새 배포 → 유형: 웹 앱 / 실행 계정: 나 / 액세스: 모든 사용자
 *   5) 나온 /exec URL 을 index.html 의 LIVE_SEARCH_URL 에 넣기
 *
 * ■ API
 *   GET /exec?cat=ai|shopping|sports|life   (카테고리 검색)
 *   GET /exec?q=다이어트                     (직접 키워드 검색)
 *   GET /exec?q=다이어트&max=8               (개수 4~12, 기본 8)
 *   GET /exec?cat=ai&range=3m               (기간 필터: 1m 최근 1개월 / 3m 최근 3개월 [기본] / 1y 최근 1년 / all 전체)
 *   → 200 JSON
 *     { ok:true, live:true, query, cat, range, publishedAfter, fetchedAt, cached, count,
 *       items:[{ id, title, channel, views, viewsText, duration, thumb, url, publishedAt, live:true }] }
 *   · range 누락/기타 값은 3m(최근 90일)로 처리, all 이면 publishedAfter 생략(전체 기간)
 *   · 동일 검색어+기간은 CacheService 로 30분 캐시 (Search.list 쿼터 100 units 절약)
 *   · ?callback=fn 이 있으면 JSONP 로도 응답 (CORS 가 막힐 때의 폴백)
 */

var CAT_QUERIES = {
  ai: 'AI 부업',
  shopping: '쇼핑 추천 리뷰',
  sports: '건강 운동',
  love: '연애 일상',
  life: '연애 일상' // 프론트 예전 표기 호환
};

var CACHE_TTL_SEC = 30 * 60;     // 30분 캐시
var RANGE_DAYS = { '1m': 30, '3m': 90, '1y': 365 }; // 기간 필터 → 일수 (all 은 publishedAfter 생략)
var DEFAULT_RANGE = '3m';        // 기본값: 최근 3개월
var CANDIDATE_SIZE = 20;         // Search.list 후보 수(기간 필터로 60초 초과가 섞여도 8건 채우도록 여유)
var DEFAULT_MAX = 8;             // 응답 개수 (4~8 권장, 최대 12)
var MAX_SHORTS_SECONDS = 60;     // 쇼츠 = 60초 이하

function doGet(e) {
  var p = (e && e.parameter) || {};
  var cb = sanitizeCallback_(p.callback);
  try {
    var payload = liveSearch_(p);
    return respond_(payload, cb);
  } catch (err) {
    var msg = (err && err.message) ? String(err.message) : String(err);
    return respond_({ ok: false, live: false, error: msg, fetchedAt: new Date().toISOString() }, cb);
  }
}

function liveSearch_(p) {
  var q = String(p.q || '').trim();
  var cat = String(p.cat || '').trim().toLowerCase();
  var query = q || CAT_QUERIES[cat] || '';
  if (!query) {
    return { ok: false, live: false, error: 'q 또는 cat(ai|shopping|sports|life) 파라미터가 필요합니다.' };
  }
  var max = parseInt(p.max, 10);
  if (!max || max < 4) max = DEFAULT_MAX;
  if (max > 12) max = 12;
  var range = normalizeRange_(p.range);

  var cacheKey = 'sb_live_v2|' + range + '|' + (q ? 'q' : 'c:' + cat) + '|' + query + '|' + max;
  var cache = CacheService.getScriptCache();
  var hit = cache.get(cacheKey);
  if (hit) {
    try {
      var cached = JSON.parse(hit);
      cached.cached = true;
      return cached;
    } catch (ignore) { /* 깨진 캐시는 새로 조회 */ }
  }

  // 1) 검색 — 조회수 높은 순(실제 YouTube) · 기간 필터(publishedAfter)
  var searchOpts = {
    q: query,
    type: 'video',
    videoDuration: 'short',
    order: 'viewCount',
    regionCode: 'KR',
    relevanceLanguage: 'ko',
    maxResults: CANDIDATE_SIZE,
    safeSearch: 'moderate'
  };
  var publishedAfter = null;
  if (RANGE_DAYS[range]) {
    publishedAfter = new Date(Date.now() - RANGE_DAYS[range] * 86400000).toISOString();
    searchOpts.publishedAfter = publishedAfter;
  }
  var search = YouTube.Search.list('id,snippet', searchOpts);

  var ids = [];
  var seen = {};
  (search.items || []).forEach(function (it) {
    var vid = it && it.id && it.id.videoId;
    var sn = (it && it.snippet) || {};
    if (!vid || seen[vid]) return;
    if (sn.liveBroadcastContent && sn.liveBroadcastContent !== 'none') return; // 라이브 제외
    seen[vid] = true;
    ids.push(vid);
  });

  if (!ids.length) {
    var empty = { ok: true, live: true, cat: cat || null, query: query, range: range, publishedAfter: publishedAfter, fetchedAt: new Date().toISOString(), cached: false, count: 0, items: [] };
    cache.put(cacheKey, JSON.stringify(empty), 300); // 빈 결과는 5분만 캐시
    return empty;
  }

  // 2) 상세 — 실제 조회수·영상 길이
  var vres = YouTube.Videos.list('snippet,statistics,contentDetails', { id: ids.join(',') });
  var items = [];
  (vres.items || []).forEach(function (v) {
    var sn = v.snippet || {};
    var st = v.statistics || {};
    var cd = v.contentDetails || {};
    var dur = parseIsoDuration_(cd.duration);
    if (!dur || dur > MAX_SHORTS_SECONDS) return; // 60초 초과(일반 영상) 제외
    var views = Number(st.viewCount || 0);
    if (!isFinite(views)) views = 0;
    var thumbs = sn.thumbnails || {};
    var thumb = (thumbs.high && thumbs.high.url) || (thumbs.medium && thumbs.medium.url) || (thumbs.default && thumbs.default.url) || ('https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg');
    items.push({
      id: v.id,
      title: decodeEntities_(sn.title || ''),
      channel: decodeEntities_(sn.channelTitle || ''),
      views: views,
      viewsText: viewsText_(views),
      duration: dur,
      thumb: thumb,
      url: 'https://www.youtube.com/shorts/' + v.id,
      publishedAt: sn.publishedAt || null,
      live: true
    });
  });

  // 3) 정확한 조회수 내림차순 정렬 (동률이면 짧은 영상 먼저)
  items.sort(function (a, b) {
    if (b.views !== a.views) return b.views - a.views;
    return a.duration - b.duration;
  });
  items = items.slice(0, max);

  var payload = {
    ok: true,
    live: true,
    cat: cat || null,
    query: query,
    range: range,
    publishedAfter: publishedAfter,
    fetchedAt: new Date().toISOString(),
    cached: false,
    count: items.length,
    items: items
  };
  try { cache.put(cacheKey, JSON.stringify(payload), CACHE_TTL_SEC); } catch (ignore) {}
  return payload;
}

/* ---------- helpers ---------- */

function normalizeRange_(r) {
  var v = String(r || '').trim().toLowerCase();
  if (v === 'all' || RANGE_DAYS[v]) return v;
  return DEFAULT_RANGE; // 누락·기타 값 → 3m(최근 90일)
}

function parseIsoDuration_(iso) {
  var m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(iso || ''));
  if (!m) return 0;
  var d = Number(m[1] || 0), h = Number(m[2] || 0), mi = Number(m[3] || 0), s = Number(m[4] || 0);
  return d * 86400 + h * 3600 + mi * 60 + Math.floor(s);
}

function viewsText_(n) {
  var txt;
  if (n >= 100000000) {
    var eok = n / 100000000;
    txt = (eok >= 10 ? Math.round(eok) : Math.round(eok * 10) / 10) + '억회';
  } else if (n >= 10000) {
    var man = n / 10000;
    txt = (man >= 100 ? Math.round(man) : Math.round(man * 10) / 10) + '만회';
  } else {
    txt = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '회';
  }
  return txt.replace('.0', '');
}

function decodeEntities_(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function sanitizeCallback_(cb) {
  var s = String(cb || '').trim();
  return /^[A-Za-z_$][0-9A-Za-z_$.]{0,60}$/.test(s) ? s : '';
}

function respond_(payload, cb) {
  var body = JSON.stringify(payload);
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + body + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(body)
    .setMimeType(ContentService.MimeType.JSON);
}

/** 에디터에서 1회 실행해 권한 승인 + 응답 확인용 */
function testSearch() {
  var r = liveSearch_({ cat: 'ai', max: '4', range: '3m' });
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}
