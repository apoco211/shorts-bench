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
