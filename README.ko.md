<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**완성도 높은 멀티 에이전트 작업 경험을 위해.**

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><img src="https://img.shields.io/github/v/release/konnga/kona?logo=github&amp;label=release&amp;color=1f6feb" alt="최신 릴리스" /></a>
  <a href="https://github.com/konnga/kona/releases"><img src="https://img.shields.io/github/downloads/konnga/kona/total?logo=github&amp;label=release%20downloads&amp;color=2ea043" alt="릴리스 다운로드" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/konnga/kona?color=d29922" alt="라이선스" /></a>
  <a href="https://konnga.github.io/kona/en/"><img src="https://img.shields.io/badge/website-English-1f6feb" alt="웹사이트" /></a>
</p>

<p>
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <b>한국어</b> ·
  <a href="README.es.md">Español</a>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="macOS 다운로드" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="Windows 다운로드" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="Linux 다운로드" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Kona 멀티 에이전트 아키텍처 흐름도" width="100%" />
</picture>

</div>

---

## 주요 기능

<table>
<tr>
<td width="34%" valign="middle">

### 분할 패널 병렬 세션

한 창에 최대 3개의 실시간 에이전트 대화를 나란히 열고 비율을 조절해, 탭 전환 없이 구현과 리뷰를 동시에 진행하고 출력을 비교할 수 있습니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Kona 분할 패널 병렬 에이전트 세션" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 멀티 에이전트 협업 & 토큰 절감

상위 모델의 설계와 가성비 모델의 Worktree 구현·읽기 전용 리뷰를 연결합니다. 이종 모델 계층 라우팅, 압축 컨텍스트 주입, 병렬 일괄 전달, 사일런트 완료로 토큰 비용을 줄이고 원클릭으로 병합합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Kona 멀티 에이전트 협업 및 실시간 토큰 절감" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 3단 워크벤치 & 백그라운드 유지

20개 이상의 로컬 에이전트를 한 창에서 실행하고 모델 전환·`@` 참조를 지원하며, 독립 데몬이 창을 닫아도 실행을 유지합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Kona 3단 데스크톱 워크벤치" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 인라인 Diff 리뷰 & Git

Diff의 줄이나 범위를 클릭해 주석을 남기고 에이전트에게 바로 전송하세요. 줄 단위 스테이징, 3-way 충돌 해결, GitHub PR까지 내장되어 있습니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Kona 인라인 Diff 리뷰 및 줄 단위 주석" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 작업 개요 & 격리 Worktree

대기 중인 모든 승인을 **Allow / Reject / Stop** 원클릭으로 처리하고, 독립 Git worktree에서 역할 프리셋과 의존성 큐로 하위 작업을 병렬 실행합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Kona 작업 개요 및 병렬 Worktree 승인" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 에디터, PTY 터미널 & 프리뷰

다국어 코드 에디터와 `⌘⇧F` 전체 검색, 창을 닫아도 이어지는 실제 `node-pty` 터미널, 권한이 격리된 `localhost` 프리뷰 브라우저를 제공합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Kona 내장 실제 PTY 터미널과 워크스페이스" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 무침투 라우팅 & Skills / MCP

전역 CLI 설정을 건드리지 않고 커스텀 프로바이더와 `cc-switch` 가져오기를 프로세스별로 주입하며, 에이전트 간 Skills와 MCP를 동기화합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Kona 무침투 모델 프로바이더 라우팅 캔버스" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 통합 사용량 & 비용 분석

로컬 에이전트 로그를 자동 집계해 연간 히트맵, 일일 토큰 추이, 캐시 적중률 및 예상 비용을 하나의 대시보드에서 확인합니다.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Kona 통합 토큰 사용량 히트맵 및 비용 분석" width="100%" />
</picture>
</td>
</tr>
</table>

---

## 지원 에이전트

Kona는 내 컴퓨터에 이미 설치된 실제 CLI와 런타임을 직접 실행합니다. 기존 계정과 모델 목록을 그대로 활용하며, 터미널에서 진행하던 네이티브 세션도 그대로 이어갈 수 있습니다.

### 네이티브 & 전용 런타임 통합

| 에이전트 | 프로토콜 | 네이티브 기록 / 재개 | 커스텀 프로바이더 | 설명 |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | 네이티브 모델 카탈로그, 승인, 세션 재개 및 격리 프로바이더 라우팅 |
| **Codex CLI** | `app-server` | ✓ | ✓ | 실제 모델 실행, 명령 승인, 권한 제어, 네이티브 재개 및 핸드오프 |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | 실제 프로세스 런타임, Kona 쓰기 승인 확장 및 커스텀 프로바이더 |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | ACP 런타임, 네이티브 기록 보존 및 커스텀 모델 라우팅 |
| **Antigravity** | `acp` | ✓ | — | 실제 ACP 실행, 네이티브 기록 읽기 및 에이전트 간 핸드오프 |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | 독립 다중 계정 프로필 및 네이티브 기록 연동 |
| **ZCode** | `app-server` | ✓ | — | 실제 런타임 드라이버 및 네이티브 세션 기록 |

### ACP 생태계 (Agent Client Protocol)

ACP 프로토콜을 지원하는 18개의 로컬 코딩 에이전트도 설치 즉시 자동 인식해 실행할 수 있습니다:

<p>
  <kbd>Cursor</kbd>&nbsp;
  <kbd>OpenCode</kbd>&nbsp;
  <kbd>Gemini CLI</kbd>&nbsp;
  <kbd>Kimi Code</kbd>&nbsp;
  <kbd>Qwen Code</kbd>&nbsp;
  <kbd>CodeBuddy</kbd>&nbsp;
  <kbd>TRAE</kbd>&nbsp;
  <kbd>Qoder</kbd>&nbsp;
  <kbd>Qoder CN</kbd>&nbsp;
  <kbd>Kiro</kbd>&nbsp;
  <kbd>GitHub Copilot</kbd>&nbsp;
  <kbd>MiniMax Code</kbd>&nbsp;
  <kbd>Goose</kbd>&nbsp;
  <kbd>Kilo CLI</kbd>&nbsp;
  <kbd>Cline</kbd>&nbsp;
  <kbd>Oh My Pi</kbd>&nbsp;
  <kbd>Hermes</kbd>&nbsp;
  <kbd>Auggie</kbd>
</p>

> **진행 중**: Doubao(오픈 플랫폼 설정 준비 완료) 및 ChatGPT 개인 워크스페이스 연동 현황은 [Readiness & Verification](docs/readiness.md)과 [Agent Setup](docs/agent-setup.md)에서 확인할 수 있습니다.

---

## 설치

### GitHub Releases에서 다운로드

**macOS**, **Windows**, **Linux**용 데스크톱 설치 파일은 **[GitHub Releases](https://github.com/konnga/kona/releases/latest)**를 통해 배포됩니다:

| 플랫폼 | 아키텍처 | 패키지 |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe` (설치 프로그램) / `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. [GitHub Releases](https://github.com/konnga/kona/releases/latest)에서 운영체제에 맞는 최신 패키지를 다운로드하세요.
2. 지원하는 로컬 Agent CLI(`claude`, `codex`, `pi` 또는 ACP CLI) 중 하나 이상이 설치 및 로그인되어 있는지 확인하거나, **Settings → Model provider**에서 커스텀 프로바이더를 추가하세요.
3. **Kona**를 실행하면 설치된 로컬 에이전트를 자동으로 감지합니다.

<details>
<summary><b>소스에서 직접 빌드 및 실행</b></summary>

**Node.js >= 22.13**와 **pnpm**이 필요합니다.

```sh
pnpm install

# 개발 모드로 데스크톱 앱 실행 (KONA_HOME으로 데이터 디렉터리 격리 가능)
pnpm dev
```

주요 검증 및 패키징 명령:

```sh
pnpm test            # 오프라인 단위 테스트 (모델 할당량 미소모)
pnpm check           # 링크 검사, 타입 검사, 단위 테스트 및 전체 빌드
pnpm package         # 현재 플랫폼용 데스크톱 설치 패키지 빌드
pnpm verify --list   # 모듈별 검증 스크립트 목록 확인
```

</details>

---

## 기여자

Kona를 함께 설계하고, 만들고, 다듬어 주시는 모든 기여자분들께 감사드립니다.

[![Kona contributors](https://contrib.rocks/image?repo=konnga/kona&max=100)](https://github.com/konnga/kona/graphs/contributors)

---

## 다음으로 보기

- [Agent Setup](docs/agent-setup.md) — 로컬 CLI 자동 탐지, 내장 설치기, 멀티 계정 및 제로 드리프트 모델 라우팅
- [Skills & MCP](docs/agent-capabilities.md) — 에이전트 간 Skills 및 MCP 서버 관리·동기화·탐색
- [Workspace](docs/workspace.md) — 세션 화면 분할, 네이티브 기록, 코드 편집기, PTY 터미널 및 내장 브라우저
- [Git Workspace](docs/git-workspace.md) — 헝크/라인 스테이징, 인라인 Diff 주석, 3-way 충돌 해결, 히스토리 및 GitHub PR
- [Work Overview](docs/work-overview.md) — 멀티 에이전트 총괄, Worktree 하위 작업, DAG 큐 및 역할 템플릿
- [Usage Dashboard](docs/usage-dashboard.md) — 42개 소스 토큰 통계, 커스텀 단가 및 상태 바 할당량
- [Settings](docs/settings.md) — 테마 외관, 환경 설정 및 키보드 단축키
- [Readiness](docs/readiness.md) — 에이전트 연동 현황, 알려진 제약 및 검증 명령어
- [Architecture Notes](.agents/notes/README.md) — 주요 아키텍처 결정 및 설계 기록

---

## 라이선스

Kona는 **[GNU Affero General Public License v3.0](LICENSE)**(`AGPL-3.0-only`) 라이선스로 배포됩니다. 수정된 버전을 배포하거나 네트워크 서비스로 제공하는 경우 동일한 라이선스로 해당 소스 코드를 공개해야 합니다.

저장소에 포함된 서드파티 데이터 및 이식 코드에는 각자의 라이선스가 유지됩니다. 자세한 내용은 [`resources/licenses/`](resources/licenses) 및 [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md)를 참고하세요.
