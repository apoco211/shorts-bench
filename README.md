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

## 🧩 후속 PR — 렌더 어댑터 · 내 PC 설치팩 안내 · 결과물 수량(A/B/C) · 유튜브 업로드 패키지 · 1:1 대본 연결 (2026-12-31)

PR #10(브라우저 MP4 렌더) 이후 후속 작업입니다. (`feat/shorts-bench-package-adapter`, base `feat/browser-mp4-cuts-render`)

- **렌더 엔진 어댑터 `RenderAdapters`** (`shorts-bench-render.js`)
  - ① `browser` — 기본 0원·설치 없음, 브라우저 자체 조립(지금 동작)
  - ② `pc-pack` — 내 PC 설치팩 `FFmpeg + GPT-SoVITS` 연결 안내 슬롯(`downloadUrl` 자리만 열어 둠)
  - ③ `cloud-gpu` — 추후 외부 수익화용 클라우드 GPU 월 구독 확장 슬롯(같은 `render(opts)` 인터페이스)
  - `window.ShortsBenchRender.{RenderAdapters, listAdapters, getAdapter, renderWith}` 로 노출.
- **④ `내 PC 설치팩 (FFmpeg + GPT-SoVITS)` 안내 섹션**: 원가 0원 원칙 안내 · 어댑터 3개 상태 · 4단계 설치 가이드(접기 + 모달) · 추후 원클릭 다운로드 버튼 자리(`#pcPackDownloadBtn[data-link-slot="pc-pack-download"]`).
- **결과물 수량 체크박스 `1개 / 2개 / 3개`**: `1개`(기본, 시연용 A안) · `2개`(A·B) · `3개`(A·B·C) 중 하나만 선택. `2개`·`3개`는 같은 컷·목소리로 스타일 변형을 순서대로 하나씩 렌더해 카드 리스트(`A안`/`B안`/`C안`)로 나란히 미리보기·선택합니다.
  - **스타일 변형**: A 에디토리얼(크림 종이 #FDF8F2 · 코랄 #E85D3F · 잉크 #1E1B18) · B 다크 시네마틱(네이비 #0B1224→#16223D · 골드 #F5B942 · 레터박스/비네트) · C 볼드 고대비(옐로 #FFE135 · 블랙 #111111)
  - **해상도 옵션**: `720×1280`(기본) / `1080×1920`(고해상도 · 실험적) — 결과 배지·캡처에 실제 생성 해상도를 그대로 표시합니다.
- **유튜브 업로드 패키지 자동 생성**(시안 선택 시): `9:16` MP4 다운로드(실제 해상도 배지) · **제목 3안** · **설명란** · **해시태그** · **고정 댓글 초안** 각 1탭 복사 · **썸네일 PNG 1장**(Canvas 프레임 미리보기+다운로드) · **`YouTube Studio` 업로드 창 바로 열기**(`https://studio.youtube.com/channel/UC/videos/upload`, 새 탭). Google OAuth 자동 업로드는 오늘은 제외.
- **전 구간 1:1 내용 연결**: `① 선택 쇼츠 / 사용자 주제` → `② 대본 Cut 1~4` → `Cut 1~4 맞춤 실사 촬영 프롬프트(장소·소품·동작·구도·현장음)` → `뮤즈 요청 큐` & `④ 자막·배지·업로드 패키지`가 같은 주제·대본 텍스트를 공유합니다. 고정 배경 문구를 폐기하고 `prompts/shorts-natural-rules.json`을 상황별(`business`/`product`/`fitness`/`love`/`info`) 컷 프롬프트로 개편했습니다.
- **`natPrompt` `"[주제·상품]"` 미치환 버그 수정**: `buildNaturalPrompt`·`applyScriptToOut`·`buildMuseRequest`·`sendMuseRequest` 전 경로에서 `[주제·상품]`·`[주제]`·`{주제}`·`{{topic}}` 등을 항상 실제 topic(없으면 기본 안내어 `주제 미입력`)으로 치환합니다.
- **샘플 체험(전자음) 경고 강화 + 기본 선택 제외**: 합성 3음 차임임을 명확히 경고하고 자동 선택하지 않습니다(저장돼 있어도 다음 로드에서 선택 해제).
- 검증: `verify_v2/e2e_v2.py` (Playwright Chromium · PC 1440×900 + 모바일 390×844) — 콘솔·pageerror 0건, A/B 2개 실제 MP4 생성, 업로드 패키지·썸네일 PNG·1080×1920 옵션·샘플 제외·natPrompt 치환 통과. 캡처: `downloads/shorts-bench-v2-pc-2026-12-31.png` · `downloads/shorts-bench-v2-mobile-2026-12-31.png`.

## 🔧 PR #11 보완 커밋 — 시청자용 설명란 · A/B/C 시각적 차별화 · 자막 세이프 존 (2026-12-31 19:33 검수 피드백)

- **설명란·제목 3안·고정 댓글 = 시청자용 자연스러운 문장**: `buildYoutubePackage`가 대본(제작 지시문)을 그대로 붙여넣지 않고, `주제 → 30초 소개 → 📌 영상에서 얻어갈 포인트 3줄 → 💬 좋아요·구독·댓글 안내 → 해시태그`로 씁니다. 주제는 **말줄임 없이 전체**를 그대로 쓰고(제목이 YouTube 100자 한도일 때만 `clipAtWord`로 단어 경계 절단), `……`·`...` 같은 말줄임 깨짐은 0건입니다. 고정 댓글도 전체 주제로 정리.
- **A안 · B안 · C안 시각적 차별화(썸네일·`<video>`·카드 미리보기 공통)**: 배경·레이아웃·타이포·배지·진행바·자막 박스가 한눈에 다른 스타일로 렌더됩니다. 실사 이미지/영상 컷이 올라가도 오버레이·프레임·상단바·자막박스·색톤 틴트가 뚜렷이 달라 바로 구분됩니다.
  - **A안 에디토리얼** — 크림 종이 `#FDF8F2` 바탕 + 사진 창 프레임 + 코랄 오렌지 `#E85D3F` 포인트/진행바 + 짙은 잉크 `#1E1B18` 타이포 + 잉크 테두리 흰 자막 카드
  - **B안 다크 시네마틱** — 다크 네이비 `#0B1224`→`#16223D` 그라데이션 + 골드/앰버 `#F5B942` 포인트 + 레터박스/비네트 + 밝은 자막·얇은 골드 진행바
  - **C안 볼드 고대비** — 선명한 옐로 `#FFE135` 바탕/상단바 + 블랙 `#111111` 굵은 카드/타이포 + 블랙/옐로 고대비 자막 박스
- **하단 자막 세이프 존**: 자막 박스 하단을 영상 높이의 **83% 지점**에 고정했습니다(하단 17% 비움 — `720×1280`이면 1062px·하단에서 218px 위, `1080×1920`이면 1594px·326px 위). A/B/C 공통이며 `<video>` 컨트롤바·쇼츠 하단 UI와 겹치지 않습니다. 진행바도 세이프 존 바로 아래로 올렸습니다. `window.ShortsBenchRender.measureSubtitle(variant, w, h, text)`·`SAFE_ZONE`으로 좌표를 측정할 수 있습니다.
- 검증: `verify_v3/e2e_v3.py` — 55/55 체크 PASS · 콘솔·pageerror 0 · 모바일 가로 넘침 0. 캡처 `downloads/shorts-bench-pr11-v2-pc-ab.png` · `downloads/shorts-bench-pr11-v2-pc-pkg.png` · `downloads/shorts-bench-pr11-v2-mobile.png` · 썸네일 `downloads/shorts-bench-pr11-v2-thumb-{A,B,C}.png`.

## ✨ UX 보완 3건 + 무료 실사 이미지 자동 생성 + ⑤ 발행 (2026-12-31)

- **④ 음성 소스 2버튼 토글** — `[🎤 내 목소리 사용]` / `[🗣️ AI TTS 사용]`. ③의 저장본을 지우지 않고 전환하고, AI TTS 선택 시 배지(`🗣️ AI TTS · 선히 — 여성`)와 `전송 payload`(`{mode:'tts', voice: renderCfg.ttsVoice}`)를 그대로 표시합니다. PC 렌더 연결 시 `/render-shorts`로 같은 payload가 전달되고, 브라우저 단독 렌더에서는 TTS 미연결을 명확히 안내합니다(가짜 생성 없음).
- **③ `[사용 중 ⟲]` 1탭 선택 해제** — `[사용 중]`을 다시 누르면 사용 해제(저장본 유지, 삭제 X), ④ 배지·요약 즉시 갱신.
- **③ 1줄 안내** — "※ 현재 브라우저 0원 렌더는 저장된 녹음 파일 그대로를 영상에 씌워요. 새 대본을 내 목소리로 자동 생성하는 기능은 PC 설치팩(GPT-SoVITS) 연결 시 지원됩니다."
- **④ `[✨ 대본 맞춤 실사 이미지 자동 생성 (무료)]`** — API 키 0개·0원. ② 대본 Cut 1~4(훅·전개·반전·핵심·CTA)에 맞춘 영어 프롬프트 4개를 만들어 무료 키리스 이미지 API(`https://image.pollinations.ai/prompt/<encoded>?width=720&height=1280&nologo=true&seed=<n>`, `Access-Control-Allow-Origin: *`)로 4장을 생성, `fetch → blob() → createObjectURL(blob) → Image` 경로로 받아 실사 컷 슬롯에 자동 체크·삽입합니다(캔버스 오염 없음 → MediaRecorder MP4 합성 통과).
  - 무료 한도: 네트워크당 약 45초에 1장(초과 시 HTTP 402 `FREE_LIMIT` + `Retry-After`). 앱이 `Retry-After`를 읽어 자동 대기 후 재시도하며 `1/4 생성 중…`, `2/4 무료 한도 대기 중… (약 N초)`, `3/4 완료` 등 진행을 표시합니다. 실패한 컷은 개별 안내 + `[재시도]`.
  - 같은 주제·같은 seed URL은 서버 캐시에서 즉시 반환됩니다. (검증 캡처는 캐시 워밍 후 재실행 기준)
- **⑤ 발행 탭** — 기존 `#ytPkg`(유튜브 업로드 패키지)를 ⑤로 이동·재사용. 상단 5탭(`① → ② → ③ → ④ → ⑤`), ④ 하단 `다음: ⑤ 발행 →`, 최종 MP4·썸네일 PNG 다운로드 + 제목 3안·설명란·해시태그·고정 댓글 1탭 복사, 채널별 바로 열기(`▶ YouTube Studio 업로드 열기` · `📝 네이버 블로그/클립 열기` · `📸 인스타 릴스 올리기`), `🤖 내 피클에 발행 요청 넘기기`(준비 중 · 추후 자동 연동 배지).
- 검증: Playwright Chromium E2E — 5탭·음성 소스 토글·payload·`[사용 중]` 해제/복귀·자동 실사 4장 삽입·tainted canvas 0·MP4 렌더(720×1280, h264/opus, 4컷)·⑤ 패키지·모바일 390/375 5탭 1줄·가로 넘침 0. 캡처: `downloads/shorts-bench-ux-autocuts-{pc,step3,step5,mobile}-2026-12-31.png`, `downloads/shorts-bench-ux-autocuts-demo-2026-12-31.mp4`.

## 📋 v2 검수 체크리스트 — 실제 결과물 우선 · 가짜 사례/복제 틀 금지 (2027-01-02)

v2 대본 ②·자동 실사 컷·④ 0원 렌더·⑤ 발행 패키지의 **검수 기준 문서**입니다(코드 변경 없음). → [`docs/v2-review-checklist.md`](docs/v2-review-checklist.md)

- **근거**: 비치콤버스 김현빈(2026-12-29)이 클로드 코드로 쇼츠 5편을 하루에 만들어 예약까지 걸었다가 **20분 만에 전부 내린** 기록 — 5편이 거의 같은 틀(복제 틀)이었고, 없는 빵집·지어낸 이름(가짜 사례)을 썼으며, 겹침·음량·길이 검수는 5편 모두 통과했지만 "끝까지 보고 싶은지"는 검수 항목에 없었다. 그뒤 실제 작동하는 고양이 게임 1편을 다시 만들어 완주율 56.1%(12/29까지 조회수 1,530회)를 기록했다.
- **원칙 3줄**: ① 실제 결과물 우선 ② 가짜 사례·복제 틀 금지 ③ 발행 전 사람이 "이걸 누가 끝까지 보고 싶어 하나"를 묻는다.
- **체크리스트 6묶음**: A 실제 결과물 우선 · B 가짜 사례·복제 틀 금지 · C 한 편 먼저(수량 결정) · D 대본 품질 4합격 기준(설계서 §3) · E 렌더·배경 검수(설계서 §1·§4, 4/4 컷 반영·비상 프리셋 표시) · F 발행 전 사람 검수.
- 수치는 원문에 적힌 값만 옮겼고, 56.1%는 1편에 대한 1회 기록이라 다른 편에 같은 값이 나온다는 근거가 아님을 문서에 명시했습니다.
