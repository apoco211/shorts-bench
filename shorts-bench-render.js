/*!
 * shorts-bench-render.js — ④ 0원 렌더: 브라우저 안에서 "실사 컷 + 내 목소리 + 자막"을 합성해 진짜 MP4를 만든다.
 *
 *  · 외부 서버 · PC 브릿지 · CDN 없이 동작합니다. (GitHub Pages 정적 호스팅 그대로)
 *  · 그림: Canvas 720×1280(9:16, 30fps)에 선택한 컷을 켄번즈 줌 + 크로스페이드로 그리고, 상단 제목·하단 자막·진행바를 얹습니다.
 *  · 소리: ③ 내 목소리(녹음 webm / 업로드 wav·mp3·m4a …)를 WebAudio 로 디코딩해 AudioBufferSourceNode → MediaStreamAudioDestinationNode 로 흘려보냅니다.
 *  · 저장: canvas.captureStream(30) + MediaStreamAudioDestinationNode 트랙을 MediaRecorder 로 묶어 "video/mp4" 컨테이너로 녹화합니다.
 *      - Chrome/Edge 126+ : video/mp4;codecs=avc1,mp4a.40.2 → H.264 + AAC MP4
 *      - AAC 인코더가 없는 Chromium/리눅스 : video/mp4;codecs=avc1,opus → H.264 + Opus MP4 (ffprobe 검증 완료)
 *      - Safari : video/mp4 (H.264 + AAC)
 *  · 실시간 녹화라 렌더 시간 ≈ 목소리 길이 (예: 9초 목소리 → 약 9~10초) — 5분 가짜 대기 없음.
 *
 *  · 스타일 변형 VARIANTS: A(에디토리얼 · 크림/코랄/잉크) · B(다크 시네마틱 · 네이비/골드/레터박스) · C(볼드 고대비 · 옐로/블랙)
 *  · 자막 세이프 존: 자막 박스 하단 = 영상 높이의 83%(하단 17% 비움, 720×1280 → 1062px · 1080×1920 비례 동일) — A/B/C 공통
 *  · 해상도 SIZES: 720×1280(기본) · 1080×1920(고해상도 · 실험적)
 *  · 렌더 엔진 어댑터 RenderAdapters:
 *      ① browser   — 기본 0원·설치 없음, 브라우저 자체 조립 (지금 동작)
 *      ② pc-pack   — 내 PC 설치팩 (FFmpeg + GPT-SoVITS) 연결 안내 슬롯
 *      ③ cloud-gpu — 추후 외부 수익화용 클라우드 GPU 월 구독 엔진 확장 슬롯 (같은 코어/인터페이스)
 *
 *  전역: window.ShortsBenchRender = {
 *    PRESETS, VARIANTS, SIZES, RenderAdapters, MAX_CUTS,
 *    pickMime, isSupported, render, renderWith, getAdapter, listAdapters,
 *    loadCutFile, drawPreset, drawFrame, makeThumbnail, buildCues, normalizeVariant, normalizeSize
 *  }
 */
(function (global) {
  'use strict';

  var W = 720, H = 1280, FPS = 30;
  var MAX_DURATION = 60;          /* 목소리가 60초를 넘으면 앞 60초만 합성 */
  var MAX_CUTS = 12;
  var MAX_FILE_BYTES = 40 * 1024 * 1024;
  var FONT = '"Pretendard","Noto Sans CJK KR","Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif';

  /* 브라우저가 지원하는 MP4 MediaRecorder MIME 우선순위 (오디오 포함 조합을 먼저) */
  var MP4_MIMES = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1.4d002a,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1,opus',
    'video/mp4;codecs=vp9,opus',
    'video/mp4;codecs=avc1',
    'video/mp4'
  ];

  /* 기본 프리셋 컷 (파일 없이 캔버스로 그리는 모션 그래픽 컷) */
  var PRESETS = [
    { id: 'ai',       label: 'AI · 부업',     c1: '#1e1b4b', c2: '#4f46e5', c3: '#22d3ee', big: 'AI · 부업',     sub: '0원 쇼츠 실험실' },
    { id: 'shopping', label: '쇼핑 · 리뷰',   c1: '#7c2d12', c2: '#f97316', c3: '#fde68a', big: '쇼핑 · 리뷰',   sub: '꿀템 발견 현장' },
    { id: 'sports',   label: '스포츠 · 건강', c1: '#064e3b', c2: '#10b981', c3: '#a7f3d0', big: '스포츠 · 건강', sub: '오늘의 루틴' },
    { id: 'love',     label: '연애 · 일상',   c1: '#831843', c2: '#fb7185', c3: '#fecdd3', big: '연애 · 일상',   sub: '공감 한 컷' }
  ];

  /* ---------- 스타일 변형 (A/B/C) — 같은 컷·목소리·자막을 서로 다른 겉옷으로 렌더 ---------- */
  var VARIANTS = [
    { id: 'A', label: 'A안 · 에디토리얼', short: '에디토리얼', desc: '크림 종이 #FDF8F2 바탕 · 코랄 오렌지 #E85D3F 포인트/진행바 · 짙은 잉크 #1E1B18 타이포' },
    { id: 'B', label: 'B안 · 다크 시네마틱', short: '다크 시네마틱', desc: '다크 네이비 #0B1224→#16223D 그라데이션 · 골드 #F5B942 포인트 · 레터박스/비네트 · 밝은 자막' },
    { id: 'C', label: 'C안 · 볼드 고대비', short: '볼드 고대비', desc: '선명한 옐로 #FFE135 바탕/상단바 · 블랙 #111111 굵은 카드/타이포 · 블랙/옐로 고대비 자막 박스' }
  ];
  /* ---------- 해상도 (실제 생성 해상도를 배지로 그대로 표시) ---------- */
  var SIZES = [
    { id: '720x1280', width: 720, height: 1280, label: '720×1280 (기본 · 9:16)' },
    { id: '1080x1920', width: 1080, height: 1920, label: '1080×1920 (고해상도 · 실험적)' }
  ];
  function normalizeVariant(v) {
    if (v && typeof v === 'object') v = v.id;
    var s = String(v == null ? 'A' : v).trim().toUpperCase();
    if (s === 'B' || s === 'C' || s === 'A') return s;
    if (s.charAt(0) === 'B' || s.charAt(0) === 'C') return s.charAt(0);
    return 'A';
  }
  function normalizeSize(w, h) {
    w = Number(w) || W; h = Number(h) || H;
    for (var i = 0; i < SIZES.length; i++) if (SIZES[i].width === w && SIZES[i].height === h) return { width: w, height: h };
    return { width: W, height: H };
  }

  function pickMime() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    for (var i = 0; i < MP4_MIMES.length; i++) {
      try { if (MediaRecorder.isTypeSupported(MP4_MIMES[i])) return MP4_MIMES[i]; } catch (e) {}
    }
    return '';
  }
  function isSupported() { return !!pickMime(); }

  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + 'B';
    if (n < 1048576) return Math.round(n / 1024) + 'KB';
    return (n / 1048576).toFixed(1) + 'MB';
  }
  function fileStamp() {
    var d = new Date();
    function p(x) { return String(x).padStart(2, '0'); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------- 프리셋 컷 그리기 (썸네일 44px부터 본편 720px까지 같은 함수) ---------- */
  function drawPreset(ctx, id, w, h) {
    var p = null;
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) p = PRESETS[i];
    if (!p) p = PRESETS[0];
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, p.c1); g.addColorStop(0.55, p.c2); g.addColorStop(1, p.c3);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    var seed = p.id.charCodeAt(0) * 131 + p.id.length * 17;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var k = 0; k < 9; k++) {
      var cx = rnd() * w, cy = rnd() * h, r = (0.08 + rnd() * 0.22) * w;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.05 + rnd() * 0.09).toFixed(3) + ')'; ctx.fill();
    }
    ctx.globalAlpha = 0.22; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, w * 0.004);
    if (p.id === 'ai') {
      for (var x = 0; x <= w; x += w * 0.125) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (var y = 0; y <= h; y += w * 0.125) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    } else if (p.id === 'shopping') {
      for (var d = -h; d < w + h; d += w * 0.18) { ctx.beginPath(); ctx.moveTo(d, h); ctx.lineTo(d + h * 0.6, 0); ctx.stroke(); }
    } else if (p.id === 'sports') {
      for (var rad = w * 0.16; rad < h; rad += w * 0.16) { ctx.beginPath(); ctx.arc(w * 0.78, h * 0.34, rad, 0, Math.PI * 2); ctx.stroke(); }
    } else {
      for (var j = 0; j < 26; j++) {
        ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, rnd() * w * 0.03 + w * 0.006, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (w >= 160) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = w * 0.03; ctx.shadowOffsetY = w * 0.01;
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 ' + Math.round(w * 0.105) + 'px ' + FONT;
      ctx.fillText(p.big, w / 2, h * 0.42);
      ctx.font = '600 ' + Math.round(w * 0.045) + 'px ' + FONT;
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.fillText(p.sub, w / 2, h * 0.42 + w * 0.115);
    } else {
      /* 작은 썸네일은 글자 대신 흰 줄무늬 */
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      rr(ctx, w * 0.2, h * 0.36, w * 0.6, h * 0.05, w * 0.02); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      rr(ctx, w * 0.28, h * 0.45, w * 0.44, h * 0.025, w * 0.015); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- 자막 큐: 스크립트를 문장 경계로 나눠 짧은 줄로 만들고 목소리 길이에 비례 배분 ---------- */
  function splitCues(text, maxLen) {
    maxLen = maxLen || 15;
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    var sentences = s.match(/[^.!?…]+[.!?…]*/g) || [s];
    var out = [];
    sentences.forEach(function (raw) {
      var sent = String(raw || '').trim();
      if (!sent) return;
      var tokens = sent.split(' ');
      var lines = [], cur = '';
      function pushCur() { if (cur) { lines.push(cur); cur = ''; } }
      tokens.forEach(function (tk) {
        if (tk.length > maxLen) {
          pushCur();
          for (var i = 0; i < tk.length; i += maxLen) lines.push(tk.slice(i, i + maxLen));
          return;
        }
        var cand = cur ? (cur + ' ' + tk) : tk;
        if (cand.length <= maxLen) cur = cand;
        else { pushCur(); cur = tk; }
      });
      pushCur();
      /* 짧은 꼬리 줄은 같은 문장의 앞 줄과 합친다 (문장 경계는 넘지 않는다) */
      if (lines.length >= 2) {
        var last = lines[lines.length - 1], prev = lines[lines.length - 2];
        if (last.length <= 4 && (prev.length + 1 + last.length) <= maxLen + 2) {
          lines.pop(); lines[lines.length - 1] = prev + ' ' + last;
        }
      }
      lines.forEach(function (l) { out.push(l); });
    });
    return out;
  }
  function buildCues(text, dur, fallbackTitle) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) clean = String(fallbackTitle || '오늘의 쇼츠').trim();
    var lines = splitCues(clean, 15);
    if (!lines.length) lines = [String(fallbackTitle || '오늘의 쇼츠').trim() || '오늘의 쇼츠'];
    var total = 0;
    lines.forEach(function (l) { total += l.length + 2; });
    var cues = [], acc = 0;
    lines.forEach(function (l) {
      var w = l.length + 2;
      var start = dur * acc / total; acc += w;
      var end = dur * acc / total;
      cues.push({ start: start, end: end, text: l });
    });
    if (cues.length) cues[cues.length - 1].end = dur;
    return cues;
  }

  /* ---------- 캔버스 텍스트 줄바꿈 (한글 폭 기준, 공백 우선) ---------- */
  function wrapLines(ctx, text, maxWidth, maxLines, font) {
    ctx.font = font;
    var str = String(text || '').replace(/\s+/g, ' ').trim();
    if (!str) return [];
    var out = [], cur = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      var test = cur + ch;
      if (ctx.measureText(test).width > maxWidth && cur) {
        var sp = cur.lastIndexOf(' ');
        var carry = '';
        if (sp > 0 && ch !== ' ') { carry = cur.slice(sp + 1); cur = cur.slice(0, sp); }
        out.push(cur);
        cur = carry + (ch === ' ' && !carry ? '' : ch);
        if (out.length >= maxLines) { break; }
      } else {
        cur = test;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
    else if (cur && out.length === maxLines) {
      var last = out[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      out[maxLines - 1] = last + '…';
    }
    return out;
  }

  /* ---------- 컷 그리기 (변형 A/B/C — 같은 컷이라도 배경·프레임·색톤이 완전히 다르게 그려진다) ---------- */
  function drawCover(ctx, src, sw, sh, zoom, dx, w, h) {
    if (!sw || !sh) return;
    var s = Math.max(w / sw, h / sh) * zoom;
    var dw = sw * s, dh = sh * s;
    var x = (w - dw) / 2 + dx;
    var y = (h - dh) / 2;
    ctx.drawImage(src, x, y, dw, dh);
  }
  /* 지정한 사각형(wx,wy,ww,wh) 안에 꽉 차게(cover) 그린다 — 변형 A(에디토리얼 프레임)·C(볼드 카드)용 */
  function drawCoverIn(ctx, src, sw, sh, wx, wy, ww, wh) {
    if (!sw || !sh) return;
    var k = Math.max(ww / sw, wh / sh);
    var dw = sw * k, dh = sh * k;
    ctx.drawImage(src, wx + (ww - dw) / 2, wy + (wh - dh) / 2, dw, dh);
  }
  function presetOf(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }
  function rndSeed(seed) { return function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }; }

  /* ===== 변형 A · 에디토리얼 — 크림 종이 #FDF8F2 · 코랄 오렌지 #E85D3F · 짙은 잉크 #1E1B18 ===== */
  function drawPresetEditorial(ctx, presetId, p, x, y, w, h) {
    var P = presetOf(presetId);
    /* 크림빛 인쇄 용지 */
    ctx.fillStyle = '#F6EBDD'; ctx.fillRect(x, y, w, h);
    /* 옅은 잉크 괘선(신문 지면 느낌) */
    ctx.fillStyle = 'rgba(30,27,24,0.10)';
    for (var k = 0; k < 7; k++) ctx.fillRect(x + w * 0.08, y + h * 0.60 + k * h * 0.028, w * 0.84, Math.max(1, w * 0.0025));
    /* 큰 코랄 원 + 잉크 링 */
    var cx = x + w * 0.66, cy = y + h * 0.34, R = w * 0.285;
    ctx.fillStyle = '#E85D3F';
    ctx.beginPath(); ctx.arc(cx + Math.sin(p * Math.PI) * w * 0.014, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1E1B18'; ctx.lineWidth = Math.max(2, w * 0.007);
    ctx.beginPath(); ctx.arc(cx - w * 0.06, cy + h * 0.015, R * 1.2, 0, Math.PI * 2); ctx.stroke();
    /* 잉크 사각 블록 + 코랄 띠 (꼭짓점 장식) */
    ctx.fillStyle = '#1E1B18'; ctx.fillRect(x + w * 0.08, y + h * 0.11, w * 0.05, w * 0.05);
    ctx.fillStyle = '#E85D3F'; ctx.fillRect(x + w * 0.08 + w * 0.065, y + h * 0.11, w * 0.26, w * 0.05);
    /* 활자: 잉크 굵은 제목 + 코랄 서브 */
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    var fs = Math.round(w * 0.135);
    ctx.font = '900 ' + fs + 'px ' + FONT;
    while (ctx.measureText(P.big).width > w * 0.84 && fs > 12) { fs -= 2; ctx.font = '900 ' + fs + 'px ' + FONT; }
    ctx.fillStyle = '#1E1B18';
    ctx.fillText(P.big, x + w * 0.08, y + h * 0.76);
    ctx.font = '800 ' + Math.round(w * 0.052) + 'px ' + FONT;
    ctx.fillStyle = '#E85D3F';
    ctx.fillText(P.sub, x + w * 0.085, y + h * 0.86);
    ctx.restore();
  }
  function drawCutA(ctx, scene, idx, p, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    /* 크림 종이 배경 + 옅은 잉크 도트 질감 */
    ctx.fillStyle = '#FDF8F2'; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.fillStyle = 'rgba(30,27,24,0.055)';
    for (var gy = px(112); gy < h; gy += px(26)) {
      for (var gx = px(18); gx < w; gx += px(26)) { ctx.beginPath(); ctx.arc(gx, gy, Math.max(1, px(1.2)), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    var wx = px(36), wy = px(120), ww = w - px(72), wh = px(560), wr = px(28);
    var zoom = 1.05 + 0.08 * p, dir = (idx % 2 === 0) ? 1 : -1, dx = dir * (p - 0.5) * ww * 0.04;
    var hasVideo = (scene.kind === 'video' && scene.video && scene.video.readyState >= 2 && scene.video.videoWidth);
    var hasImage = (scene.kind === 'image' && scene.img && scene.img.naturalWidth);
    ctx.save();
    rr(ctx, wx, wy, ww, wh, wr); ctx.clip();
    if (hasVideo || hasImage) {
      var src = hasVideo ? scene.video : scene.img;
      var sw = hasVideo ? scene.video.videoWidth : scene.img.naturalWidth;
      var sh = hasVideo ? scene.video.videoHeight : scene.img.naturalHeight;
      ctx.save(); ctx.translate(wx + ww / 2 + dx, wy + wh / 2); ctx.scale(zoom, zoom); ctx.translate(-(wx + ww / 2), -(wy + wh / 2));
      drawCoverIn(ctx, src, sw, sh, wx, wy, ww, wh);
      ctx.restore();
      ctx.fillStyle = 'rgba(232,93,63,0.12)'; ctx.fillRect(wx, wy, ww, wh);      /* 코랄 워밍 틴트 */
      ctx.fillStyle = 'rgba(253,248,242,0.10)'; ctx.fillRect(wx, wy, ww, wh);    /* 크림 페이퍼 톤 */
    } else {
      drawPresetEditorial(ctx, scene.kind === 'preset' ? scene.presetId : 'ai', p, wx, wy, ww, wh);
    }
    /* 창 아래쪽은 종이로 잦아든다 */
    var fg = ctx.createLinearGradient(0, wy + wh - px(170), 0, wy + wh);
    fg.addColorStop(0, 'rgba(253,248,242,0)'); fg.addColorStop(1, 'rgba(253,248,242,0.62)');
    ctx.fillStyle = fg; ctx.fillRect(wx, wy + wh - px(170), ww, px(170));
    ctx.restore();
    /* 잉크 테두리 + 코랄 모서리 띠 */
    ctx.save();
    ctx.lineWidth = px(5); ctx.strokeStyle = '#1E1B18';
    rr(ctx, wx, wy, ww, wh, wr); ctx.stroke();
    ctx.fillStyle = '#E85D3F';
    ctx.fillRect(wx + px(24), wy + wh - px(16), px(130), px(16));
    ctx.fillRect(wx + px(24) + px(138), wy + wh - px(16), px(20), px(16));
    ctx.restore();
  }

  /* ===== 변형 B · 다크 시네마틱 — 네이비 #0B1224→#16223D · 골드 #F5B942 · 레터박스/비네트 ===== */
  function drawPresetCinematic(ctx, presetId, p, w, h) {
    var P = presetOf(presetId);
    /* 골드 스포트라이트 + 네이비 무대 */
    var glow = ctx.createRadialGradient(w * 0.5, h * 0.41, 0, w * 0.5, h * 0.41, w * 0.78);
    glow.addColorStop(0, 'rgba(245,185,66,0.34)'); glow.addColorStop(0.45, 'rgba(245,185,66,0.09)'); glow.addColorStop(1, 'rgba(245,185,66,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    /* 별 먼지 */
    var rnd = rndSeed(7);
    for (var k = 0; k < 46; k++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.07 + rnd() * 0.20).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(rnd() * w, h * 0.10 + rnd() * h * 0.72, Math.max(0.6, rnd() * w * 0.004), 0, Math.PI * 2); ctx.fill();
    }
    /* 시네마 필름 라인 (골드) */
    ctx.strokeStyle = 'rgba(245,185,66,0.26)'; ctx.lineWidth = Math.max(1, w * 0.003);
    for (var i = 1; i <= 3; i++) { var yy = h * (0.585 + i * 0.035); ctx.beginPath(); ctx.moveTo(w * 0.12, yy); ctx.lineTo(w * 0.88, yy); ctx.stroke(); }
    /* 골드 링 */
    var R = w * 0.24 + Math.sin(p * Math.PI) * w * 0.012;
    ctx.fillStyle = 'rgba(245,185,66,0.10)';
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.41, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(245,185,66,0.88)'; ctx.lineWidth = Math.max(2, w * 0.008);
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.41, R, 0, Math.PI * 2); ctx.stroke();
    /* 활자: 밝은 화이트 + 골드 서브 */
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = w * 0.04; ctx.shadowOffsetY = w * 0.01;
    var fs = Math.round(w * 0.12);
    ctx.font = '900 ' + fs + 'px ' + FONT;
    while (ctx.measureText(P.big).width > w * 0.86 && fs > 12) { fs -= 2; ctx.font = '900 ' + fs + 'px ' + FONT; }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(P.big, w * 0.5, h * 0.41);
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#F5B942';
    ctx.font = '700 ' + Math.round(w * 0.045) + 'px ' + FONT;
    ctx.fillText(P.sub, w * 0.5, h * 0.41 + w * 0.15);
    ctx.restore();
  }
  function drawCutB(ctx, scene, idx, p, w, h) {
    /* 다크 네이비 그라데이션 배경 (#0B1224 → #16223D) */
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0B1224'); bg.addColorStop(0.55, '#101A30'); bg.addColorStop(1, '#16223D');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    var zoom = 1.05 + 0.08 * p, dir = (idx % 2 === 0) ? 1 : -1, dx = dir * (p - 0.5) * w * 0.04;
    var hasVideo = (scene.kind === 'video' && scene.video && scene.video.readyState >= 2 && scene.video.videoWidth);
    var hasImage = (scene.kind === 'image' && scene.img && scene.img.naturalWidth);
    if (hasVideo || hasImage) {
      var src = hasVideo ? scene.video : scene.img;
      var sw = hasVideo ? scene.video.videoWidth : scene.img.naturalWidth;
      var sh = hasVideo ? scene.video.videoHeight : scene.img.naturalHeight;
      ctx.save(); ctx.translate(w / 2 + dx, h / 2); ctx.scale(zoom, zoom); ctx.translate(-w / 2, -h / 2);
      drawCoverIn(ctx, src, sw, sh, 0, 0, w, h);
      ctx.restore();
      /* 네이비 시네마 틴트 */
      ctx.fillStyle = 'rgba(11,18,36,0.44)'; ctx.fillRect(0, 0, w, h);
      var tg = ctx.createLinearGradient(0, 0, w, h);
      tg.addColorStop(0, 'rgba(11,18,36,0.30)'); tg.addColorStop(1, 'rgba(22,34,61,0.58)');
      ctx.fillStyle = tg; ctx.fillRect(0, 0, w, h);
    } else {
      drawPresetCinematic(ctx, scene.kind === 'preset' ? scene.presetId : 'ai', p, w, h);
    }
  }

  /* ===== 변형 C · 볼드 고대비 — 옐로 #FFE135 · 블랙 #111111 ===== */
  function drawPresetBold(ctx, presetId, p, x, y, w, h) {
    var P = presetOf(presetId);
    ctx.fillStyle = '#FFE135'; ctx.fillRect(x, y, w, h);
    /* 굵은 블랙 대각선 밴드 */
    ctx.save();
    ctx.fillStyle = '#111111';
    ctx.translate(x + w * 0.5, y + h * 0.5); ctx.rotate(-0.26);
    ctx.fillRect(-w, -h * 0.30, w * 2, h * 0.085);
    ctx.fillRect(-w, h * 0.16, w * 2, h * 0.036);
    ctx.restore();
    /* 블랙 원 + 옐로 점 */
    ctx.fillStyle = '#111111'; ctx.beginPath(); ctx.arc(x + w * 0.80, y + h * 0.20, w * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFE135'; ctx.beginPath(); ctx.arc(x + w * 0.80, y + h * 0.20, w * 0.05, 0, Math.PI * 2); ctx.fill();
    /* 활자: 블랙 굵게 */
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    var fs = Math.round(w * 0.145);
    ctx.font = '900 ' + fs + 'px ' + FONT;
    while (ctx.measureText(P.big).width > w * 0.84 && fs > 12) { fs -= 2; ctx.font = '900 ' + fs + 'px ' + FONT; }
    ctx.fillStyle = '#111111';
    ctx.fillText(P.big, x + w * 0.07, y + h * 0.66);
    /* 서브: 블랙 박스 + 옐로 글자 */
    ctx.font = '900 ' + Math.round(w * 0.056) + 'px ' + FONT;
    var sw = ctx.measureText(P.sub).width + w * 0.08;
    ctx.fillStyle = '#111111';
    ctx.fillRect(x + w * 0.07, y + h * 0.72, sw, w * 0.10);
    ctx.fillStyle = '#FFE135';
    ctx.fillText(P.sub, x + w * 0.07 + w * 0.04, y + h * 0.72 + w * 0.07);
    ctx.restore();
  }
  function drawCutC(ctx, scene, idx, p, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    /* 선명한 옐로 바탕 + 검정 도트 패턴 */
    ctx.fillStyle = '#FFE135'; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.fillStyle = 'rgba(17,17,17,0.10)';
    for (var gy = 0; gy < h; gy += px(22)) for (var gx = 0; gx < w; gx += px(22)) { ctx.beginPath(); ctx.arc(gx, gy, Math.max(1, px(1.6)), 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    var cardX = px(28), cardY = px(232), cardW = w - px(56), cardH = px(664), cardR = px(24);
    var zoom = 1.05 + 0.08 * p, dir = (idx % 2 === 0) ? 1 : -1, dx = dir * (p - 0.5) * cardW * 0.04;
    var hasVideo = (scene.kind === 'video' && scene.video && scene.video.readyState >= 2 && scene.video.videoWidth);
    var hasImage = (scene.kind === 'image' && scene.img && scene.img.naturalWidth);
    ctx.save();
    rr(ctx, cardX, cardY, cardW, cardH, cardR); ctx.clip();
    if (hasVideo || hasImage) {
      var src = hasVideo ? scene.video : scene.img;
      var sw = hasVideo ? scene.video.videoWidth : scene.img.naturalWidth;
      var sh = hasVideo ? scene.video.videoHeight : scene.img.naturalHeight;
      ctx.save(); ctx.translate(cardX + cardW / 2 + dx, cardY + cardH / 2); ctx.scale(zoom, zoom); ctx.translate(-(cardX + cardW / 2), -(cardY + cardH / 2));
      drawCoverIn(ctx, src, sw, sh, cardX, cardY, cardW, cardH);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,225,53,0.10)'; ctx.fillRect(cardX, cardY, cardW, cardH);   /* 옐로 하이콘트라스트 틴트 */
      ctx.fillStyle = 'rgba(17,17,17,0.10)'; ctx.fillRect(cardX, cardY, cardW, cardH);
    } else {
      drawPresetBold(ctx, scene.kind === 'preset' ? scene.presetId : 'ai', p, cardX, cardY, cardW, cardH);
    }
    ctx.restore();
    /* 두꺼운 블랙 카드 테두리 */
    ctx.save();
    ctx.lineWidth = px(14); ctx.strokeStyle = '#111111';
    rr(ctx, cardX, cardY, cardW, cardH, cardR); ctx.stroke();
    ctx.restore();
  }

  function drawCut(ctx, scene, idx, p, w, h, variant) {
    variant = normalizeVariant(variant);
    if (variant === 'B') { drawCutB(ctx, scene, idx, p, w, h); return; }
    if (variant === 'C') { drawCutC(ctx, scene, idx, p, w, h); return; }
    drawCutA(ctx, scene, idx, p, w, h);
  }
  function syncVideo(scene, active, local) {
    if (scene.kind !== 'video' || !scene.video) return;
    var v = scene.video;
    try {
      if (active) {
        if (v.paused) {
          var maxT = (isFinite(v.duration) && v.duration > 0) ? Math.max(0, v.duration - 0.05) : 0;
          v.currentTime = Math.max(0, Math.min(local || 0, maxT));
          var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
        }
      } else if (!v.paused) { v.pause(); }
    } catch (e) {}
  }

  /* ---------- 오버레이 공통: 지금 화면에 보여 줄 자막 큐 ---------- */
  function cueAt(t, dur, cues) {
    var cue = null;
    for (var i = 0; i < cues.length; i++) {
      if (t >= cues[i].start && t < cues[i].end) { cue = cues[i]; break; }
    }
    if (!cue && cues.length && t >= dur) cue = cues[cues.length - 1];
    return cue;
  }
  function topicTag(topic) {
    return '#' + String(topic || '').replace(/\s+/g, '');
  }
  function subtitleLines(ctx, cue, maxWidth, maxLines, font) {
    if (!cue) return [];
    return wrapLines(ctx, cue.text, maxWidth, maxLines, font);
  }

  /* ---------- 자막 안전 여백(Safe Zone) ----------
     <video> 컨트롤바 · 쇼츠 하단 UI에 자막이 가리지 않도록, 자막 박스 하단을 영상 높이의 83% 지점에 고정한다.
     → 하단에서 17% 비움: 720×1280 이면 1062px(하단에서 218px 위), 1080×1920 이면 1594px(비례 동일).
     A/B/C 세 스타일 모두 같은 safeBottom(h) 기준을 쓴다. (검증 기준: y + h <= height * 0.84) */
  var SAFE_BOTTOM_RATIO = 0.83;
  var SAFE_MIN_RATIO = 0.80;   /* 하단 20% 이상 비움 */
  var SAFE_MAX_RATIO = 0.84;   /* 하단 16% 이상 비움 */
  function safeBottom(h) { return Math.round(h * SAFE_BOTTOM_RATIO); }
  function progressY(h) { var s = h / 1280; return safeBottom(h) + Math.round(18 * s); }

  /* ---------- 변형별 자막 레이아웃 (그리기·검증 공용) ---------- */
  function subtitleMetrics(variant, w) {
    var s = w / 720;
    if (variant === 'B') return { maxW: w - Math.round(120 * s), font: Math.round(48 * s), lh: Math.round(64 * s), boxed: false, blockExtra: Math.round(28 * s), firstAscent: Math.round(58 * s) };
    if (variant === 'C') return { maxW: w - Math.round(150 * s), font: Math.round(42 * s), lh: Math.round(58 * s), boxed: true, boxPadX: Math.round(30 * s), boxPadY: Math.round(20 * s), gap: Math.round(12 * s), firstAscent: Math.round(38 * s) };
    return { maxW: w - Math.round(170 * s), font: Math.round(46 * s), lh: Math.round(62 * s), boxed: true, boxPadX: Math.round(34 * s), boxPadY: Math.round(22 * s), gap: Math.round(14 * s), firstAscent: Math.round(40 * s) };
  }
  function layoutSubtitle(ctx, variant, cue, w, h) {
    variant = normalizeVariant(variant);
    var m = subtitleMetrics(variant, w);
    var font = '800 ' + m.font + 'px ' + FONT;
    var text = cue ? String(cue.text == null ? '' : cue.text) : '';
    if (!text.replace(/\s+/g, '')) return null;
    var lines = wrapLines(ctx, text, m.maxW, 2, font);
    if (!lines.length) return null;
    var n = lines.length;
    var bottom = safeBottom(h);
    var s = w / 720;
    if (!m.boxed) {
      /* B: 박스 없는 시네마틱 자막 — 블록 하단 = safeBottom */
      var bh = n * m.lh + m.blockExtra;
      var by = bottom - bh;
      return { variant: variant, lines: lines, font: font, lh: m.lh, boxed: false, x: Math.round(72 * s), y: by, w: w - Math.round(144 * s), h: bh, bottom: bottom, baseFirst: by + m.firstAscent, padX: 0, padY: 0 };
    }
    var blockW = 0;
    lines.forEach(function (ln) { blockW = Math.max(blockW, ctx.measureText(ln).width); });
    var boxW = Math.min(w - Math.round(60 * s), blockW + m.boxPadX * 2);
    var boxH = n * m.lh + m.boxPadY * 2 - m.gap;
    var boxX = Math.round((w - boxW) / 2);
    var boxY = bottom - boxH;
    return { variant: variant, lines: lines, font: font, lh: m.lh, boxed: true, x: boxX, y: boxY, w: Math.round(boxW), h: boxH, bottom: bottom, baseFirst: boxY + m.boxPadY + m.firstAscent, padX: m.boxPadX, padY: m.boxPadY };
  }
  /* 자막 박스 좌표 측정(검증용) — 실제 그리기와 같은 layoutSubtitle을 쓴다 */
  function measureSubtitle(variant, width, height, text) {
    var v = normalizeVariant(variant);
    var size = normalizeSize(width, height);
    var canvas = document.createElement('canvas');
    canvas.width = size.width; canvas.height = size.height;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var lay = layoutSubtitle(ctx, v, { text: String(text == null ? '' : text) }, size.width, size.height);
    if (!lay) return null;
    var rect = { x: lay.x, y: lay.y, w: lay.w, h: lay.h };
    return {
      variant: v, width: size.width, height: size.height,
      rect: rect, bottom: payloadBottom(lay), bottomFromEdge: size.height - payloadBottom(lay),
      bottomRatio: Number((payloadBottom(lay) / size.height).toFixed(4)),
      safeBottomRatio: SAFE_BOTTOM_RATIO, minRatio: SAFE_MIN_RATIO, maxRatio: SAFE_MAX_RATIO,
      lines: lay.lines.length, ok: payloadBottom(lay) <= size.height * SAFE_MAX_RATIO
    };
    function payloadBottom(l) { return l.y + l.h; }
  }

  /* ---------- 변형 A · 에디토리얼 자막 오버레이 ---------- */
  function drawOverlaysA(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    /* 상단 크림 바 + 잉크 헤어라인 + 코랄 포인트 */
    ctx.fillStyle = '#FDF8F2'; ctx.fillRect(0, 0, w, px(96));
    ctx.fillStyle = 'rgba(30,27,24,0.28)'; ctx.fillRect(0, px(96), w, Math.max(1, px(2)));
    ctx.fillStyle = '#E85D3F'; ctx.fillRect(px(44), px(94), px(120), Math.max(2, px(4)));
    ctx.fillStyle = '#E85D3F'; ctx.fillRect(px(44), px(38), px(16), px(16));
    ctx.font = '800 ' + px(24) + 'px ' + FONT; ctx.textAlign = 'left'; ctx.fillStyle = '#1E1B18';
    ctx.fillText('빌더스튜디오랩 · 에디토리얼', px(70), px(60));
    ctx.textAlign = 'right'; ctx.font = '800 ' + px(22) + 'px ' + FONT; ctx.fillStyle = '#E85D3F';
    ctx.fillText((idx + 1) + ' / ' + n + ' 컷', w - px(44), px(60));

    /* 사진 창 위 에디토리얼 라벨 (잉크 칩 + 크림 글자) */
    ctx.textAlign = 'left'; ctx.font = '800 ' + px(20) + 'px ' + FONT;
    var tagTxt = 'EDITORIAL · ' + (idx + 1) + '/' + n;
    var tw0 = ctx.measureText(tagTxt).width;
    ctx.fillStyle = '#1E1B18'; ctx.fillRect(px(58), px(614), tw0 + px(26), px(38));
    ctx.fillStyle = '#FDF8F2'; ctx.fillText(tagTxt, px(71), px(641));

    /* 제목: 짙은 잉크 타이포 + 코랄 밑줄 */
    ctx.textAlign = 'left';
    var tFont = '900 ' + px(46) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(88), 2, tFont);
    ctx.fillStyle = '#1E1B18';
    var ty = px(748);
    tl.forEach(function (ln) { ctx.fillText(ln, px(44), ty); ty += px(52); });
    ctx.fillStyle = '#E85D3F';
    rr(ctx, px(44), ty - px(30), px(86), px(8), px(2)); ctx.fill();
    ty += px(18);

    if (topic) {
      ctx.font = '800 ' + px(25) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = '#E85D3F';
      rr(ctx, px(44), ty - px(32), tw + px(30), px(44), px(6)); ctx.fill();
      ctx.fillStyle = '#FFF9F3';
      ctx.fillText(label, px(59), ty);
    }

    /* 자막: 화이트 카드 + 잉크 테두리 + 코랄 왼쪽 바 (하단 h*0.83 세이프 존) */
    var lay = layoutSubtitle(ctx, 'A', cue, w, h);
    if (lay) {
      ctx.fillStyle = '#FFFCF6';
      rr(ctx, lay.x, lay.y, lay.w, lay.h, px(14)); ctx.fill();
      ctx.lineWidth = px(4); ctx.strokeStyle = '#1E1B18';
      rr(ctx, lay.x, lay.y, lay.w, lay.h, px(14)); ctx.stroke();
      ctx.fillStyle = '#E85D3F';
      rr(ctx, lay.x + px(7), lay.y + px(10), px(9), lay.h - px(20), px(4)); ctx.fill();
      ctx.fillStyle = '#1E1B18'; ctx.textAlign = 'center'; ctx.font = lay.font;
      for (var j = 0; j < lay.lines.length; j++) ctx.fillText(lay.lines[j], w / 2, lay.baseFirst + j * lay.lh);
    }

    /* 진행 바: 코랄 그라데이션 (세이프 존 바로 아래) */
    var bx = px(44), bw = w - px(88), by = progressY(h), bh = px(10);
    ctx.fillStyle = 'rgba(30,27,24,0.14)';
    rr(ctx, bx, by, bw, bh, px(5)); ctx.fill();
    var pg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    pg.addColorStop(0, '#E85D3F'); pg.addColorStop(1, '#F29B6B');
    ctx.fillStyle = pg;
    var w2 = Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1));
    rr(ctx, bx, by, w2, bh, px(5)); ctx.fill();
    ctx.restore();
  }

  /* ---------- 변형 B · 다크 시네마틱 자막 오버레이 ---------- */
  function drawOverlaysB(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    var barTop = px(104), barBot = px(210);
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    /* 시네마틱 레터박스 + 비네트 */
    ctx.fillStyle = 'rgba(5,8,16,0.95)';
    ctx.fillRect(0, 0, w, barTop);
    ctx.fillRect(0, h - barBot, w, barBot);
    var vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    /* 레터박스 경계 골드 라인 */
    ctx.fillStyle = 'rgba(245,185,66,0.78)';
    ctx.fillRect(0, barTop - Math.max(1, px(2)), w, Math.max(1, px(2)));
    ctx.fillRect(0, h - barBot, w, Math.max(1, px(2)));

    /* 상단 레터박스: 골드 브랜드 + 컷 카운터 */
    ctx.font = '700 ' + px(21) + 'px ' + FONT;
    ctx.textAlign = 'left'; ctx.fillStyle = '#F5B942';
    ctx.fillText('빌더스튜디오랩 · 다크 시네마틱', px(44), px(62));
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.fillText((idx + 1) + ' / ' + n + ' 컷', w - px(44), px(62));

    /* 제목: 중앙 정렬 화이트 + 골드 라인 */
    ctx.textAlign = 'center';
    var tFont = '800 ' + px(44) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(100), 2, tFont);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = px(18); ctx.shadowOffsetY = px(3);
    var ty = barTop + px(74);
    tl.forEach(function (ln) { ctx.fillText(ln, w / 2, ty); ty += px(54); });
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#F5B942';
    ctx.fillRect(w / 2 - px(36), ty - px(30), px(72), px(4));
    ty += px(16);

    if (topic) {
      ctx.font = '700 ' + px(23) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      rr(ctx, w / 2 - (tw + px(28)) / 2, ty - px(30), tw + px(28), px(40), px(6)); ctx.fill();
      ctx.strokeStyle = 'rgba(245,185,66,0.85)'; ctx.lineWidth = px(2);
      rr(ctx, w / 2 - (tw + px(28)) / 2, ty - px(30), tw + px(28), px(40), px(6)); ctx.stroke();
      ctx.fillStyle = '#F5B942';
      ctx.fillText(label, w / 2, ty);
    }

    /* 자막: 박스 없이 밝은 자막 + 골드 라인 (하단 h*0.83 세이프 존) */
    var lay = layoutSubtitle(ctx, 'B', cue, w, h);
    if (lay) {
      ctx.fillStyle = '#F5B942';
      ctx.fillRect(w / 2 - px(24), lay.y - px(16), px(48), px(4));
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.95)'; ctx.shadowBlur = px(22); ctx.shadowOffsetY = px(4);
      ctx.font = lay.font; ctx.textAlign = 'center';
      for (var j = 0; j < lay.lines.length; j++) ctx.fillText(lay.lines[j], w / 2, lay.baseFirst + j * lay.lh);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    }

    /* 진행 바: 얇은 골드 라인 (세이프 존 바로 아래) */
    var bx = px(44), bw = w - px(88), by = progressY(h), bh = px(6);
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#F5B942';
    ctx.fillRect(bx, by, Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1)), bh);
    ctx.restore();
  }

  /* ---------- 변형 C · 볼드 고대비 자막 오버레이 ---------- */
  function drawOverlaysC(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    /* 상단 옐로 바 + 두꺼운 블랙 라인 */
    var barH = px(150);
    ctx.fillStyle = '#FFE135'; ctx.fillRect(0, 0, w, barH);
    ctx.fillStyle = '#111111'; ctx.fillRect(0, barH - px(10), w, px(10));
    ctx.textAlign = 'left';
    ctx.font = '900 ' + px(20) + 'px ' + FONT; ctx.fillStyle = '#111111';
    ctx.fillText('빌더스튜디오랩 · 볼드', px(44), px(42));
    /* 컷 번호: 블랙 배지 + 옐로 글자 */
    var cntTxt = (idx + 1) + ' / ' + n + ' 컷';
    ctx.font = '900 ' + px(20) + 'px ' + FONT;
    var cw = ctx.measureText(cntTxt).width + px(28);
    ctx.fillStyle = '#111111';
    rr(ctx, w - px(44) - cw, px(18), cw, px(38), px(8)); ctx.fill();
    ctx.fillStyle = '#FFE135'; ctx.textAlign = 'center';
    ctx.fillText(cntTxt, w - px(44) - cw / 2, px(45));
    /* 제목: 상단바 안 블랙 굵은 타이포 (2줄) */
    ctx.textAlign = 'left';
    var tFont = '900 ' + px(36) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(88), 2, tFont);
    ctx.fillStyle = '#111111';
    var tyC = px(88);
    tl.forEach(function (ln) { ctx.fillText(ln, px(44), tyC); tyC += px(44); });
    /* 주제: 블랙 칩 + 옐로 글자 */
    if (topic) {
      ctx.font = '900 ' + px(24) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = '#111111';
      rr(ctx, px(44), barH + px(20), tw + px(32), px(46), px(8)); ctx.fill();
      ctx.fillStyle = '#FFE135';
      ctx.fillText(label, px(60), barH + px(52));
    }
    /* 자막 박스: 블랙 박스 + 옐로 글자 (하단 h*0.83 세이프 존) */
    var lay = layoutSubtitle(ctx, 'C', cue, w, h);
    if (lay) {
      ctx.fillStyle = '#111111';
      rr(ctx, lay.x, lay.y, lay.w, lay.h, px(10)); ctx.fill();
      ctx.fillStyle = '#FFE135';
      rr(ctx, lay.x + px(12), lay.y + px(12), px(10), lay.h - px(24), px(2)); ctx.fill();
      ctx.fillStyle = '#FFE135'; ctx.textAlign = 'center'; ctx.font = lay.font;
      for (var j = 0; j < lay.lines.length; j++) ctx.fillText(lay.lines[j], w / 2, lay.baseFirst + j * lay.lh);
    }
    /* 진행 바: 두꺼운 블랙 (세이프 존 바로 아래) */
    var bx = px(44), bw = w - px(88), by = progressY(h), bh = px(14);
    ctx.fillStyle = 'rgba(17,17,17,0.22)';
    rr(ctx, bx, by, bw, bh, px(3)); ctx.fill();
    ctx.fillStyle = '#111111';
    var w2 = Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1));
    rr(ctx, bx, by, w2, bh, px(3)); ctx.fill();
    ctx.restore();
  }

  function drawOverlays(ctx, t, dur, idx, n, cues, title, topic, variant, w, h) {
    variant = normalizeVariant(variant);
    var cue = cueAt(t, dur, cues);
    if (variant === 'B') { drawOverlaysB(ctx, t, dur, idx, n, cue, title, topic, w, h); return; }
    if (variant === 'C') { drawOverlaysC(ctx, t, dur, idx, n, cue, title, topic, w, h); return; }
    drawOverlaysA(ctx, t, dur, idx, n, cue, title, topic, w, h);
  }

  function drawFrame(ctx, t, dur, scenes, cues, title, topic, opts) {
    opts = opts || {};
    var w = opts.w || (ctx.canvas && ctx.canvas.width) || W;
    var h = opts.h || (ctx.canvas && ctx.canvas.height) || H;
    var variant = normalizeVariant(opts.variant);
    var n = scenes.length;
    var per = dur / n;
    var idx = Math.min(n - 1, Math.floor(t / per));
    if (idx < 0) idx = 0;
    var local = Math.max(0, t - idx * per);
    var p = per > 0 ? Math.min(1, local / per) : 0;
    if (!opts.noSync) for (var i = 0; i < n; i++) syncVideo(scenes[i], i === idx, local);
    ctx.save();
    ctx.globalAlpha = 1;
    var fade = Math.min(0.28, per * 0.25);
    if (idx > 0 && local < fade) {
      drawCut(ctx, scenes[idx - 1], idx - 1, 1, w, h, variant);
      ctx.globalAlpha = local / fade;
      drawCut(ctx, scenes[idx], idx, p, w, h, variant);
      ctx.globalAlpha = 1;
    } else {
      drawCut(ctx, scenes[idx], idx, p, w, h, variant);
    }
    ctx.restore();
    drawOverlays(ctx, t, dur, idx, n, cues, title, topic, variant, w, h);
  }

  /* ---------- 목소리 디코딩 ---------- */
  function decodeVoice(actx, dataUrl) {
    return fetch(dataUrl).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        function ok(buf) { if (settled) return; settled = true; resolve(buf); }
        function bad(err) { if (settled) return; settled = true; reject(new Error('목소리 파일을 해석하지 못했어요: ' + ((err && err.message) || 'decode error'))); }
        var ret;
        try { ret = actx.decodeAudioData(ab, ok, bad); } catch (e) { bad(e); return; }
        if (ret && ret.then) ret.then(ok, bad);
      });
    });
  }

  /* ---------- 컷 파일 불러오기 (이미지 / 영상 클립) ---------- */
  function loadCutFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('파일이 없어요')); return; }
      if (file.size > MAX_FILE_BYTES) { reject(new Error('파일이 너무 커요 (최대 40MB)')); return; }
      var type = String(file.type || '').toLowerCase();
      var name = String(file.name || '컷').replace(/\.[^.]+$/, '').slice(0, 28) || '컷';
      var isImage = /^image\//.test(type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || '');
      var isVideo = /^video\//.test(type) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name || '');
      if (isVideo) {
        var vurl = URL.createObjectURL(file);
        var v = document.createElement('video');
        v.muted = true; v.defaultMuted = true; v.playsInline = true;
        v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
        v.loop = true; v.preload = 'auto';
        var settled = false;
        var to = setTimeout(function () {
          if (settled) return; settled = true;
          URL.revokeObjectURL(vurl);
          reject(new Error('영상 클립을 읽는 데 시간이 너무 걸려요'));
        }, 10000);
        v.onloadedmetadata = function () {
          if (settled) return; settled = true; clearTimeout(to);
          if (!v.videoWidth) { URL.revokeObjectURL(vurl); reject(new Error('영상 클립에 화면 정보가 없어요')); return; }
          try { v.currentTime = 0.05; } catch (e) {}
          resolve({
            kind: 'video', name: name, video: v, url: vurl,
            durText: (isFinite(v.duration) ? v.duration.toFixed(1) + '초' : '영상 클립'),
            sizeText: fmtSize(file.size)
          });
        };
        v.onerror = function () {
          if (settled) return; settled = true; clearTimeout(to);
          URL.revokeObjectURL(vurl);
          reject(new Error('이 영상 형식은 브라우저가 열지 못해요 (MP4·WEBM 권장)'));
        };
        v.src = vurl;
        try { v.load(); } catch (e) {}
      } else if (isImage) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          if (!img.naturalWidth) { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했어요')); return; }
          resolve({ kind: 'image', name: name, img: img, url: url, sizeText: fmtSize(file.size) });
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error('이 이미지 형식은 브라우저가 열지 못해요 (JPG·PNG·WEBP 권장)'));
        };
        img.src = url;
      } else {
        reject(new Error('이미지(JPG·PNG·WEBP)나 영상 클립(MP4·WEBM)만 넣을 수 있어요'));
      }
    });
  }

  function primeVideos(scenes) {
    var list = scenes.filter(function (s) { return s.kind === 'video' && s.video; });
    return Promise.all(list.map(function (sc) {
      var v = sc.video;
      return new Promise(function (resolve) {
        var done = false;
        function fin() { if (done) return; done = true; resolve(); }
        var to = setTimeout(fin, 2500);
        if (v.readyState >= 2) { try { v.currentTime = 0.05; } catch (e) {} setTimeout(fin, 150); return; }
        v.addEventListener('loadeddata', function () {
          clearTimeout(to);
          try { v.currentTime = 0.05; } catch (e) {}
          setTimeout(fin, 150);
        }, { once: true });
        v.addEventListener('error', function () { clearTimeout(to); fin(); }, { once: true });
      });
    }));
  }

  /* ---------- 본체: 실시간 합성 → MP4 Blob ---------- */
  function render(opts) {
    opts = opts || {};
    var scenes = opts.cuts || [];
    var title = String(opts.title || '오늘의 쇼츠').trim() || '오늘의 쇼츠';
    var topic = String(opts.topic || '').trim();
    var text = String(opts.text || '').trim();
    var variant = normalizeVariant(opts.variant);
    var size = normalizeSize(opts.width, opts.height);
    var wd = size.width, ht = size.height;
    function step(k, pct, msg) { if (opts.onStep) { try { opts.onStep(k, pct, msg); } catch (e) {} } }
    function prog(r, t, d) { if (opts.onProgress) { try { opts.onProgress(r, t, d); } catch (e) {} } }

    return new Promise(function (resolve, reject) {
      if (!scenes.length) { reject(new Error('실사 컷을 1장 이상 선택해 주세요.')); return; }
      if (!opts.voice || !opts.voice.dataUrl) { reject(new Error('내 목소리가 비어 있어요. ③에서 녹음하거나 파일을 올려 주세요.')); return; }
      var mime = pickMime();
      if (!mime) { reject(new Error('이 브라우저는 MP4 직접 렌더를 지원하지 않아요. Chrome·Edge·Safari 최신 버전에서 열어 주세요.')); return; }
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) { reject(new Error('이 브라우저는 WebAudio를 지원하지 않아요.')); return; }

      var canvas = opts.canvas || document.createElement('canvas');
      canvas.width = wd; canvas.height = ht;
      var ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) { reject(new Error('캔버스를 열지 못했어요.')); return; }

      var actx = null;
      try { actx = new AC({ sampleRate: 48000 }); } catch (e) { try { actx = new AC(); } catch (e2) { actx = null; } }
      if (!actx) { reject(new Error('WebAudio를 열지 못했어요.')); return; }

      step('prep', 3, '컷·자막을 배치하는 중…');
      var used = false;
      function closeActx() { if (used) return; used = true; try { actx.close(); } catch (e) {} }

      decodeVoice(actx, opts.voice.dataUrl).then(function (audioBuf) {
        var dur = Math.min(audioBuf.duration, MAX_DURATION);
        if (!isFinite(dur) || dur < 0.4) throw new Error('목소리 길이가 너무 짧아요 (' + (Number(audioBuf.duration) || 0).toFixed(2) + '초).');
        var cues = buildCues(text, dur, title);
        step('audio', 6, '내 목소리 ' + dur.toFixed(1) + '초 · 자막 ' + cues.length + '큐 준비 완료');

        return primeVideos(scenes).then(function () {
          return new Promise(function (res, rej) {
            /* 1) 스트림 구성: 캔버스(영상) + WebAudio 목소리(오디오) */
            var stream;
            try { stream = canvas.captureStream(FPS); }
            catch (e) { rej(new Error('캔버스 화면을 녹화로 연결하지 못했어요: ' + ((e && e.message) || e))); return; }
            var dest = actx.createMediaStreamDestination();
            var srcNode = actx.createBufferSource();
            srcNode.buffer = audioBuf;
            var gain = actx.createGain(); gain.gain.value = 1.0;
            srcNode.connect(gain); gain.connect(dest);
            dest.stream.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });

            /* 2) MediaRecorder(MP4) */
            var mr;
            try { mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2400000, audioBitsPerSecond: 128000 }); }
            catch (e) { try { mr = new MediaRecorder(stream, { mimeType: mime }); } catch (e2) { rej(new Error('MediaRecorder를 시작하지 못했어요: ' + ((e2 && e2.message) || e.message))); return; } }
            var chunks = [];
            var failed = null;
            mr.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
            mr.onerror = function (ev) { failed = new Error('녹화 오류: ' + ((ev && ev.error && ev.error.name) || 'MediaRecorder')); };
            var stopPromise = new Promise(function (r) { mr.onstop = r; });

            step('encode', 8, '[' + variant + '안] 브라우저에서 실시간 MP4로 합성하는 중…');
            drawFrame(ctx, 0, dur, scenes, cues, title, topic, { w: wd, h: ht, variant: variant });

            var iv = null, hardTimer = null, finishing = false;
            function finish() {
              if (finishing) return; finishing = true;
              clearInterval(iv); clearTimeout(hardTimer);
              try { if (mr.state !== 'inactive') mr.stop(); } catch (e) {}
              stopPromise.then(function () {
                try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
                try { actx.close(); } catch (e) {}
                if (failed) { rej(failed); return; }
                var blob = new Blob(chunks, { type: 'video/mp4' });
                if (blob.size < 4000) { rej(new Error('MP4 파일이 만들어지지 않았어요 (' + blob.size + '바이트).')); return; }
                blob.slice(0, 12).arrayBuffer().then(function (ab) {
                  var b = new Uint8Array(ab);
                  var sig = String.fromCharCode(b[4], b[5], b[6], b[7]);
                  if (sig !== 'ftyp') { rej(new Error('MP4 서명(ftyp)이 없어요 — 브라우저 버전을 확인해 주세요.')); return; }
                  step('done', 100, 'MP4 회수 완료');
                  res({
                    blob: blob, url: URL.createObjectURL(blob),
                    filename: 'shorts-bench-' + fileStamp() + '-' + variant + '.mp4',
                    mimeType: mr.mimeType || mime, requestedMime: mime,
                    duration: dur, width: wd, height: ht, variant: variant,
                    cuts: scenes.length, cues: cues.length, cuesData: cues, size: blob.size
                  });
                }).catch(rej);
              });
            }

            function tick() {
              if (finishing || failed) { if (failed) finish(); return; }
              var t = actx.currentTime - t0;
              if (t < 0) return;
              if (t >= dur) {
                drawFrame(ctx, dur, dur, scenes, cues, title, topic, { w: wd, h: ht, variant: variant });
                prog(1, dur, dur);
                finish();
                return;
              }
              if (t - lastT >= 1 / (FPS * 1.25)) {
                lastT = t;
                drawFrame(ctx, t, dur, scenes, cues, title, topic, { w: wd, h: ht, variant: variant });
                prog(t / dur, t, dur);
              }
            }
            var t0 = 0, lastT = -1;

            var resuming;
            try { resuming = (actx.state === 'suspended') ? actx.resume() : Promise.resolve(); } catch (e) { resuming = Promise.resolve(); }
            Promise.resolve(resuming).catch(function () {}).then(function () {
              try { mr.start(1000); } catch (e) { rej(new Error('MediaRecorder 시작 실패: ' + ((e && e.message) || e))); return; }
              t0 = actx.currentTime + 0.12;
              try { srcNode.start(t0); } catch (e) {}
              iv = setInterval(tick, 16);
              try { global.requestAnimationFrame(function raf() { tick(); if (!finishing) global.requestAnimationFrame(raf); }); } catch (e) {}
              hardTimer = setTimeout(finish, (dur + 25) * 1000);
            });
          });
        });
      }).then(function (result) {
        resolve(result);
      }).catch(function (err) {
        closeActx();
        try { if (opts.onFail) opts.onFail(err); } catch (e) {}
        reject(err);
      });
    });
  }

  /* ---------- 썸네일 프레임 1장 (Canvas → PNG dataURL) ---------- */
  function makeThumbnail(opts) {
    opts = opts || {};
    var size = normalizeSize(opts.width, opts.height);
    var w = size.width, h = size.height;
    var variant = normalizeVariant(opts.variant);
    var dur = Number(opts.duration) || 3;
    if (!(dur > 0.5)) dur = 3;
    var t = (opts.time != null) ? Math.max(0, Math.min(Number(opts.time) || 0, dur)) : Math.min(1.2, dur * 0.35);
    var title = String(opts.title || '오늘의 쇼츠').trim() || '오늘의 쇼츠';
    var topic = String(opts.topic || '').trim();
    var cues = (Array.isArray(opts.cuesData) && opts.cuesData.length) ? opts.cuesData : buildCues(opts.text || '', dur, title);
    var scenes = (Array.isArray(opts.cuts) && opts.cuts.length) ? opts.cuts : [{ kind: 'preset', presetId: 'ai' }];
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return '';
    try {
      drawFrame(ctx, t, dur, scenes, cues, title, topic, { w: w, h: h, variant: variant, noSync: true });
      return canvas.toDataURL('image/png');
    } catch (e) { return ''; }
  }

  /* ---------- 렌더 엔진 어댑터 (같은 render(opts) 인터페이스로 엔진만 갈아 끼운다) ----------
     · browser   : 기본 0원 · 설치 없음 — 브라우저 자체 조립 (Canvas + WebAudio + MediaRecorder)
     · pc-pack   : 내 PC 설치팩 (FFmpeg + GPT-SoVITS) — 원가 0원, 내 PC 자원으로 렌더. 지금은 연결 안내 슬롯.
     · cloud-gpu : 추후 외부 수익화용 클라우드 GPU 월 구독 확장 슬롯 — 같은 코어 위에 겉옷만 바꿔 붙인다.
        확장 방법: { id, label, cost, install, status, isSupported(), render(opts) → Promise<{blob?,url?,filename,mimeType,duration,width,height,variant,cuts,cues,size}> }
        를 구현해 이 객체에 추가하면 화면의 어댑터 목록·renderWith(adapterId, opts) 가 그대로 연결된다. */
  var RenderAdapters = {
    browser: {
      id: 'browser', order: 1, label: '브라우저 직접 렌더',
      tagline: '0원 · 설치 없음 — 내 브라우저가 직접 조립',
      cost: '0원', install: false, status: 'ready', statusLabel: '지금 바로 사용',
      description: 'Canvas + WebAudio + MediaRecorder. 실사 컷 · 내 목소리 · 자막을 브라우저 안에서 바로 합성해 MP4로 저장합니다.',
      isSupported: isSupported,
      render: function (opts) { return render(opts); }
    },
    'pc-pack': {
      id: 'pc-pack', order: 2, label: '내 PC 설치팩 (FFmpeg + GPT-SoVITS)',
      tagline: '0원 · 내 PC에 한 번 설치 — FFmpeg + GPT-SoVITS 고정 보이스',
      cost: '0원 (내 PC 자원)', install: true, status: 'guide', statusLabel: '연결 안내 · 원클릭 링크 자리',
      description: '내 PC에서 무료 오픈소스 FFmpeg + GPT-SoVITS로 자막 · 목소리 복제 · BGM 덕킹을 돌리는 설치팩입니다. 설치 가이드와 추후 원클릭 다운로드 링크 자리를 ④ 화면에 안내합니다.',
      guideUrl: '', downloadUrl: '',   /* ← 추후 원클릭 배포 링크가 준비되면 여기에 넣는다 */
      isSupported: function () { return false; },
      render: function () { return Promise.reject(new Error('내 PC 설치팩은 연결 안내 단계입니다 — ④의 [내 PC 설치팩 (FFmpeg + GPT-SoVITS)] 안내를 확인해 주세요.')); }
    },
    'cloud-gpu': {
      id: 'cloud-gpu', order: 3, label: '클라우드 GPU (월 구독)',
      tagline: '추후 외부 수익화용 확장 슬롯 — 같은 코어, 겉옷만 교체',
      cost: '월 구독 (예정)', install: false, status: 'planned', statusLabel: '확장 슬롯 (미연결)',
      description: '같은 render(opts) 인터페이스 뒤에 클라우드 GPU 렌더 API를 붙이는 확장 슬롯입니다. 외부 수익화용 월 구독 엔진으로, 지금은 인터페이스만 열어 둡니다.',
      isSupported: function () { return false; },
      render: function () { return Promise.reject(new Error('클라우드 GPU 어댑터는 아직 연결되지 않은 확장 슬롯입니다.')); }
    }
  };
  function getAdapter(id) { return RenderAdapters[id] || RenderAdapters.browser; }
  function listAdapters() {
    return [RenderAdapters.browser, RenderAdapters['pc-pack'], RenderAdapters['cloud-gpu']].sort(function (a, b) { return a.order - b.order; });
  }
  function renderWith(adapterId, opts) {
    var ad = getAdapter(adapterId);
    if (!ad.isSupported()) return Promise.reject(new Error(ad.label + ' 어댑터는 지금 바로 실행할 수 없습니다.'));
    return ad.render(opts);
  }

  global.ShortsBenchRender = {
    WIDTH: W, HEIGHT: H, FPS: FPS,
    MAX_DURATION: MAX_DURATION, MAX_CUTS: MAX_CUTS,
    PRESETS: PRESETS,
    VARIANTS: VARIANTS,
    SIZES: SIZES,
    RenderAdapters: RenderAdapters,
    pickMime: pickMime,
    isSupported: isSupported,
    render: render,
    renderWith: renderWith,
    getAdapter: getAdapter,
    listAdapters: listAdapters,
    loadCutFile: loadCutFile,
    drawPreset: drawPreset,
    drawFrame: drawFrame,
    SAFE_ZONE: { bottomRatio: SAFE_BOTTOM_RATIO, minRatio: SAFE_MIN_RATIO, maxRatio: SAFE_MAX_RATIO },
    safeBottom: function (h) { return safeBottom(h); },
    layoutSubtitle: function (variant, w, h, text) { var c = document.createElement('canvas'); return layoutSubtitle(c.getContext('2d'), variant, { text: text }, w, h); },
    measureSubtitle: measureSubtitle,
    makeThumbnail: makeThumbnail,
    buildCues: buildCues,
    normalizeVariant: normalizeVariant,
    normalizeSize: normalizeSize
  };
})(typeof window !== 'undefined' ? window : this);
