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
 *  · 스타일 변형 VARIANTS: A(기본 코랄/강조형) · B(다크 시네마틱 자막형) · C(클린 미니멀 상단바형)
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
    { id: 'A', label: 'A안 · 기본 코랄/강조형', short: '기본 코랄/강조형', desc: '코랄 배지 · 코랄 강조 자막 박스 · 코랄 진행바' },
    { id: 'B', label: 'B안 · 다크 시네마틱 자막형', short: '다크 시네마틱 자막형', desc: '시네마틱 레터박스 · 골드 포인트 자막 · 얇은 골드 진행바' },
    { id: 'C', label: 'C안 · 클린 미니멀 상단바형', short: '클린 미니멀 상단바형', desc: '화이트 상단바 · 다크 텍스트 자막 칩 · 민트 진행바' }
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

  /* ---------- 컷 그리기 ---------- */
  function drawCover(ctx, src, sw, sh, zoom, dx, w, h) {
    if (!sw || !sh) return;
    var s = Math.max(w / sw, h / sh) * zoom;
    var dw = sw * s, dh = sh * s;
    var x = (w - dw) / 2 + dx;
    var y = (h - dh) / 2;
    ctx.drawImage(src, x, y, dw, dh);
  }
  function drawCut(ctx, scene, idx, p, w, h) {
    var dir = (idx % 2 === 0) ? 1 : -1;
    var zoom = 1.05 + 0.08 * p;
    var dx = dir * (p - 0.5) * w * 0.04;
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, w, h);
    if (scene.kind === 'preset') {
      ctx.save();
      ctx.translate(w / 2 + dx, h / 2); ctx.scale(zoom, zoom); ctx.translate(-w / 2, -h / 2);
      drawPreset(ctx, scene.presetId, w, h);
      ctx.restore();
    } else if (scene.kind === 'video' && scene.video && scene.video.readyState >= 2 && scene.video.videoWidth) {
      drawCover(ctx, scene.video, scene.video.videoWidth, scene.video.videoHeight, zoom, dx, w, h);
    } else if (scene.kind === 'image' && scene.img && scene.img.naturalWidth) {
      drawCover(ctx, scene.img, scene.img.naturalWidth, scene.img.naturalHeight, zoom, dx, w, h);
    } else {
      drawPreset(ctx, 'ai', w, h);
    }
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

  /* ---------- 변형 A · 기본 코랄/강조형 ---------- */
  function drawOverlaysA(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    /* 상·하 코랄빛 다크 그라데이션 */
    var g = ctx.createLinearGradient(0, 0, 0, px(480));
    g.addColorStop(0, 'rgba(24,8,14,0.84)'); g.addColorStop(0.55, 'rgba(24,8,14,0.36)'); g.addColorStop(1, 'rgba(24,8,14,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, px(480));
    var g2 = ctx.createLinearGradient(0, h - px(640), 0, h);
    g2.addColorStop(0, 'rgba(18,6,12,0)'); g2.addColorStop(0.55, 'rgba(18,6,12,0.66)'); g2.addColorStop(1, 'rgba(18,6,12,0.95)');
    ctx.fillStyle = g2; ctx.fillRect(0, h - px(640), w, px(640));

    ctx.save();
    ctx.textBaseline = 'alphabetic';
    /* 브랜드 · 컷 번호 (코랄 배지) */
    ctx.font = '800 ' + px(24) + 'px ' + FONT;
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText('빌더스튜디오랩 · 0원 렌더', px(44), px(66));
    var cntTxt = (idx + 1) + ' / ' + n + ' 컷';
    ctx.font = '800 ' + px(21) + 'px ' + FONT;
    var cw = ctx.measureText(cntTxt).width + px(26);
    ctx.fillStyle = '#ff5a5f';
    rr(ctx, w - px(44) - cw, px(34), cw, px(40), px(20)); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText(cntTxt, w - px(44) - cw / 2, px(61));

    /* 제목 + 코랄 강조 밑줄 */
    ctx.textAlign = 'left';
    var tFont = '900 ' + px(46) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(88), 2, tFont);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = px(14); ctx.shadowOffsetY = px(3);
    var ty = px(138);
    tl.forEach(function (ln) { ctx.fillText(ln, px(44), ty); ty += px(56); });
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#ff5a5f';
    rr(ctx, px(44), ty - px(30), px(86), px(7), px(3)); ctx.fill();
    ty += px(18);

    if (topic) {
      ctx.font = '800 ' + px(25) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = '#ff5a5f';
      rr(ctx, px(44), ty - px(32), tw + px(30), px(44), px(22)); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, px(59), ty);
    }

    /* 자막: 다크 박스 + 코랄 왼쪽 강조 바 */
    if (cue) {
      var cFont = '800 ' + px(46) + 'px ' + FONT;
      var cl = subtitleLines(ctx, cue, w - px(170), 2, cFont);
      var lh = px(62), padX = px(34), padY = px(22);
      var blockW = 0;
      cl.forEach(function (ln) { blockW = Math.max(blockW, ctx.measureText(ln).width); });
      var boxW = Math.min(w - px(60), blockW + padX * 2);
      var boxH = cl.length * lh + padY * 2 - px(14);
      var boxX = (w - boxW) / 2, boxY = h - px(100) - boxH;
      ctx.fillStyle = 'rgba(24,8,14,0.82)';
      rr(ctx, boxX, boxY, boxW, boxH, px(20)); ctx.fill();
      ctx.fillStyle = '#ff5a5f';
      rr(ctx, boxX, boxY + px(8), px(7), boxH - px(16), px(4)); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      for (var j = 0; j < cl.length; j++) ctx.fillText(cl[j], w / 2, boxY + padY + px(40) + j * lh);
    }

    /* 진행 바: 코랄 그라데이션 */
    var bx = px(44), bw = w - px(88), by = h - px(46), bh = px(10);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    rr(ctx, bx, by, bw, bh, px(5)); ctx.fill();
    var pg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    pg.addColorStop(0, '#ff5a5f'); pg.addColorStop(1, '#ffb199');
    ctx.fillStyle = pg;
    var w2 = Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1));
    rr(ctx, bx, by, w2, bh, px(5)); ctx.fill();
    ctx.restore();
  }

  /* ---------- 변형 B · 다크 시네마틱 자막형 ---------- */
  function drawOverlaysB(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    /* 시네마틱 레터박스(상·하 검정 바) + 비네트 */
    var barTop = px(104), barBot = px(210);
    ctx.fillStyle = 'rgba(0,0,0,0.92)';
    ctx.fillRect(0, 0, w, barTop);
    ctx.fillRect(0, h - barBot, w, barBot);
    var vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.textBaseline = 'alphabetic';
    /* 상단 바: 골드 브랜드 + 컷 카운터 */
    ctx.font = '700 ' + px(21) + 'px ' + FONT;
    ctx.textAlign = 'left'; ctx.fillStyle = '#fbbf24';
    ctx.fillText('빌더스튜디오랩 · 0원 렌더', px(44), px(62));
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.fillText((idx + 1) + ' / ' + n + ' 컷', w - px(44), px(62));

    /* 제목: 중앙 정렬 + 골드 얇은 선 */
    ctx.textAlign = 'center';
    var tFont = '800 ' + px(44) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(100), 2, tFont);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = px(18); ctx.shadowOffsetY = px(3);
    var ty = barTop + px(74);
    tl.forEach(function (ln) { ctx.fillText(ln, w / 2, ty); ty += px(54); });
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(w / 2 - px(36), ty - px(30), px(72), px(3));
    ty += px(16);

    if (topic) {
      ctx.font = '700 ' + px(23) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      rr(ctx, w / 2 - (tw + px(28)) / 2, ty - px(30), tw + px(28), px(40), px(6)); ctx.fill();
      ctx.strokeStyle = 'rgba(251,191,36,0.85)'; ctx.lineWidth = px(2);
      rr(ctx, w / 2 - (tw + px(28)) / 2, ty - px(30), tw + px(28), px(40), px(6)); ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(label, w / 2, ty);
    }

    /* 자막: 박스 없이 시네마틱 자막 — 흰 글씨 + 강한 그림자 + 골드 라인 */
    if (cue) {
      var cFont = '800 ' + px(48) + 'px ' + FONT;
      var cl = subtitleLines(ctx, cue, w - px(120), 2, cFont);
      var lh = px(64);
      var baseY = h - barBot - px(46);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(w / 2 - px(24), baseY - cl.length * lh - px(26), px(48), px(3));
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.95)'; ctx.shadowBlur = px(22); ctx.shadowOffsetY = px(4);
      for (var j = 0; j < cl.length; j++) ctx.fillText(cl[j], w / 2, baseY - (cl.length - 1 - j) * lh + px(8));
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    }

    /* 진행 바: 얇은 골드 라인 (하단 레터박스 안쪽) */
    var bx = px(44), bw = w - px(88), by = h - px(36), bh = px(4);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(bx, by, Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1)), bh);
    ctx.restore();
  }

  /* ---------- 변형 C · 클린 미니멀 상단바형 ---------- */
  function drawOverlaysC(ctx, t, dur, idx, n, cue, title, topic, w, h) {
    var s = w / 720;
    function px(x) { return Math.round(x * s); }
    /* 상단 화이트 클린 바 + 민트 라인 */
    var barH = px(150);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillStyle = '#14b8a6';
    ctx.fillRect(0, barH - px(4), w, px(4));

    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = '800 ' + px(22) + 'px ' + FONT;
    ctx.fillStyle = '#0f172a';
    ctx.fillText('빌더스튜디오랩', px(44), px(42));
    ctx.textAlign = 'right';
    ctx.font = '700 ' + px(20) + 'px ' + FONT;
    ctx.fillStyle = '#64748b';
    ctx.fillText((idx + 1) + ' / ' + n + ' 컷', w - px(44), px(42));

    /* 제목: 상단바 안에 다크 텍스트 (1줄) */
    ctx.textAlign = 'left';
    var tFont = '800 ' + px(36) + 'px ' + FONT;
    var tl = wrapLines(ctx, title, w - px(88), 1, tFont);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(tl[0] || title, px(44), px(96));

    /* 주제: 민트 아웃라인 화이트 칩 (상단바 아래) */
    var ty = barH + px(48);
    if (topic) {
      ctx.font = '800 ' + px(23) + 'px ' + FONT;
      var label = topicTag(topic);
      var tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      rr(ctx, px(44), ty - px(30), tw + px(28), px(40), px(20)); ctx.fill();
      ctx.strokeStyle = '#14b8a6'; ctx.lineWidth = px(2);
      rr(ctx, px(44), ty - px(30), tw + px(28), px(40), px(20)); ctx.stroke();
      ctx.fillStyle = '#0f766e';
      ctx.fillText(label, px(58), ty);
    }

    /* 자막: 화이트 클린 칩 + 다크 텍스트 */
    if (cue) {
      var cFont = '800 ' + px(42) + 'px ' + FONT;
      var cl = subtitleLines(ctx, cue, w - px(150), 2, cFont);
      var lh = px(58), padX = px(30), padY = px(20);
      var blockW = 0;
      cl.forEach(function (ln) { blockW = Math.max(blockW, ctx.measureText(ln).width); });
      var boxW = Math.min(w - px(60), blockW + padX * 2);
      var boxH = cl.length * lh + padY * 2 - px(12);
      var boxX = (w - boxW) / 2, boxY = h - px(108) - boxH;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.shadowColor = 'rgba(15,23,42,.22)'; ctx.shadowBlur = px(20); ctx.shadowOffsetY = px(6);
      rr(ctx, boxX, boxY, boxW, boxH, px(26)); ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center';
      for (var j = 0; j < cl.length; j++) ctx.fillText(cl[j], w / 2, boxY + padY + px(38) + j * lh);
    }

    /* 진행 바: 민트 그라데이션 */
    var bx = px(44), bw = w - px(88), by = h - px(46), bh = px(8);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    rr(ctx, bx, by, bw, bh, px(4)); ctx.fill();
    var pg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    pg.addColorStop(0, '#14b8a6'); pg.addColorStop(1, '#06b6d4');
    ctx.fillStyle = pg;
    var w2 = Math.max(bh, bw * Math.min(1, dur > 0 ? t / dur : 1));
    rr(ctx, bx, by, w2, bh, px(4)); ctx.fill();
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
      drawCut(ctx, scenes[idx - 1], idx - 1, 1, w, h);
      ctx.globalAlpha = local / fade;
      drawCut(ctx, scenes[idx], idx, p, w, h);
      ctx.globalAlpha = 1;
    } else {
      drawCut(ctx, scenes[idx], idx, p, w, h);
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
    makeThumbnail: makeThumbnail,
    buildCues: buildCues,
    normalizeVariant: normalizeVariant,
    normalizeSize: normalizeSize
  };
})(typeof window !== 'undefined' ? window : this);
