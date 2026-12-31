# shorts-bench

카테고리별 인기 한국어 YouTube Shorts의 구조(3초 훅·전개·리듬)만 벤치마킹해 내 주제와 내 목소리로 0원 영상 제작까지 이어 주는 단일 HTML 웹앱입니다.
`index.html` 하나가 앱 전체이며, GitHub Pages 주소(https://apoco211.github.io/shorts-bench/)로 바로 열립니다.
`prompts/shorts-natural-rules.json`은 자연촬영 프롬프트 규칙(앱이 자동으로 읽음), `pickle-reasons-30s.mp4`는 ④ 시연용 30초 AI 내레이션 샘플 영상(1차 데모는 `demo-29s.mp4`), `icon-192.png`는 파비콘입니다.
`shorts-bench-render.md`와 `backend/render-relay.gs`는 사무실 PC 렌더 연결(④ 0원 렌더) 설정 설명과 선택용 Apps Script 중계 코드입니다. 토큰·비밀값은 들어 있지 않습니다.
원본: `apoco211/content-studio` PR #9 (`feat/ot300-shorts-bench`, `3e84f05`)에서 분리했습니다.

## 🤖 AI 내레이션 30초 시연 샘플 (2026-12-29 · PR #5)

- ④ **0원 렌더**에 `[🤖 AI 내레이션 30초 시연 재생]` 버튼을 추가했습니다. 누르면 PC 렌더 4단계(PC 대기열 → BGM 자동 매칭 → AI 음성 합성 → 자막·PiP·덕킹 믹스)가 약 13.5초 동안 진행된 뒤, 맨 마지막 결과 플레이어에 **`pickle-reasons-30s.mp4`**(720×1280 · 30fps · H.264/AAC · 29.64초 · 약 3.5MB · faststart)가 자동 재생됩니다.
  - 원본은 `downloads/pickle-reasons-30s-20261229.mp4` (1080×1920 · 16.4MB) — `ffmpeg -vf scale=720:1280 -r 30 -c:v libx264 -crf 24 -c:a aac -b:a 128k -movflags +faststart`로 최적화.
  - 내용: AI 내레이션(edge-tts, 내 목소리 아님) + 실사 3컷 + 자막 + BGM 덕킹 믹스 · 9:16 세로.
- **PC 렌더 연결이 없는 상태**에서 기본 `[PC 0원 영상 제작 시작]`을 눌러도 같은 시연이 재생됩니다(내 목소리 녹음이 선택돼 있어도 샘플은 AI 내레이션).
- 결과 배지: **`🤖 AI 내레이션 · 30초 시연 샘플`** — 실제 PC 브릿지 렌더(`실제 PC 렌더`)와 구분됩니다.
- **PC 렌더 연결(렌더 키·중계)이 설정돼 있으면 기존 `/render-shorts` 실전 렌더(PR #4)가 그대로 동작**합니다. 이 시연은 실제 기능이 아니라 미리 만든 샘플 재생입니다 — 30초 영상 실제 렌더는 PC에서 약 5분 소요(자동 연결은 추후).
- 롱폼 16:9 선택 시 시연 버튼은 비활성화됩니다(샘플은 숏폼 9:16).

## 🎬 앱 안에서 끝나는 실제 MP4 렌더 + 실사 컷 선택 (2026-12-31)

③에서 녹음·업로드한 **내 실제 목소리**와 ④에서 고른 **실사 컷(이미지·영상 클립 여러 장 + 기본 프리셋 4종)**을 브라우저 안에서 바로 합성해 **진짜 MP4(`video/mp4`, `ftyp isom`)**로 재생·다운로드합니다. 외부 서버·PC 브릿지·CDN 없이 동작합니다.

- **④ 실사 컷 선택 카드**: 기본 프리셋 컷 4종(AI·부업 / 쇼핑·리뷰 / 스포츠·건강 / 연애·일상, 캔버스 모션 그래픽)을 누르거나 `＋ 이미지·영상 올리기`로 JPG·PNG·WEBP 이미지와 MP4·WEBM 영상 클립을 여러 장(최대 12장, 파일당 40MB) 올립니다. 고른 순서대로 `1 → 2 → 3…` 미리보기가 표시되고 ◀ ▶ 로 순서를 바꾸고 ✕ 로 뻽니다. 목소리 길이를 컷 수로 나눠 각 컷이 같은 시간을 차지하며 켄번즈 줌 + 크로스페이드로 이어집니다.
- **③ 내 목소리**: 마이크 녹음(MediaRecorder, 최대 30초) 또는 파일 업로드(wav·mp3·m4a·webm·ogg). 녹음·업로드한 목소리가 ④ 버튼 한 번으로 MP4의 소리 트랙에 그대로 들어갑니다.
- **④ 0원 렌더 버튼 하나**: `0원 영상 제작 시작 · MP4 바로 만들기` → ① 컷·자막 배치 → ② 내 목소리 디코딩 → ③ 실시간 MP4 합성 → ④ MP4 회수. 결과는 `#demoVideo`에서 바로 재생되고 [MP4 다운로드] 버튼으로 `shorts-bench-YYYYMMDD-HHMMSS.mp4` 저장입니다.
- **합성 방식(`shorts-bench-render.js`)**: Canvas 720×1280(9:16, 30fps)에 컷·상단 제목·#주제 배지·하단 자막(대본을 문장 경계로 15자 안팎 큐로 자동 분배)·진행바를 그럽니다. WebAudio `decodeAudioData`로 목소리를 디코딩해 `AudioBufferSourceNode → MediaStreamAudioDestinationNode`로 흘리고, `canvas.captureStream(30)` + `MediaRecorder`로 `video/mp4`를 녹화합니다.
  - Chrome/Edge 126+ (Windows·macOS·Android)·Safari: `video/mp4;codecs=avc1,mp4a.40.2` → **H.264 + AAC MP4**
  - AAC 인코더가 없는 Chromium(리눅스·오픈소스 빌드): `video/mp4;codecs=avc1,opus` → **H.264 + Opus MP4** (ffprobe 검증: h264 Constrained Baseline 720×1280 + opus 48kHz)
- **소요 시간 = 목소리 길이** (실시간 녹화, 예: 9초 목소리 → 약 9.4초). 5분 가짜 대기 없음. 합성 중에는 탭을 앞에 두세요(배경 탭은 타이머 감산으로 느려질 수 있음). 목소리는 최대 60초까지 사용하며 그 이상은 앞 60초만 합성합니다.
- **예전 30초 샘플 자동 재생은 기본 꺼짐**(`FORCE_SAMPLE_DEMO=false`). 내 목소리가 없고 PC 렌더 연결(렌더 키·중계)도 없으면 ③으로 안내합니다. PC 브릿지 `/render-shorts`는 **내 실제 목소리 없이 AI 기본 성우(TTS)로 렌더할 때만** 쓰입니다.
- `shorts-bench-render.js`만 따로 추가된 파일이고, 기존 헤더·로고·탭·CSS는 건드리지 않았습니다. 검증 결과와 샘플: `downloads/shorts-bench-verified-demo-2026-12-31.mp4` · `downloads/shorts-bench-render-e2e-2026-12-31.png`.
