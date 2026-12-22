# LexiCraft

**English** | [简体中文](./README-zh-CN.md)

> [!CAUTION]
> **Disclaimer — Prototype Only**
> This project is a personal learning and demo prototype. It is **unmaintained**, has **not undergone any security audit**, and is **strictly prohibited for production use**. Do not expose it in public/untrusted environments or enter privileged API keys or sensitive data.

> [!NOTE]
> **Target Audience**: LexiCraft is specifically built for **native Simplified Chinese speakers** learning advanced English reading vocabulary (B1 → C2 / GRE). While all English practice passages, sentences, and lexical items are authentic English, the UI and word-by-word rationales are written in Simplified Chinese.

A local-first editorial reading vocabulary training web app featuring sense recognition, multi-slot connotation/nuance contrast, collocation boundaries, 4+1 discourse cloze, an interactive nuance workbench, Meara stratified self-calibration, and FSRS spaced repetition.

## Key Features
- **11 Built-In Hand-Crafted 22-Point Sets** (zero API required): Covers all four difficulty bands — Band 1 (B1), Band 2 (B2 ×3), Band 3 (C1 ×5), and Band 4 (C2/GRE ×2) — totaling 54 distinct target words.
- **Anti-Blind-Guess 4-Stage Drill & Pre-Start Mode Lock**:
  - Part 1: Sense recognition (5 pts)
  - Part 2: Shared-pool connotation & nuance contrast, 3 clusters × 4 words → 2 slots (6 pts)
  - Part 3: Shared-pool collocation contrast, 2 clusters × 4 verbs → 3 slots (6 pts)
  - Part 4: 4+1 discourse cloze with 1 pool carryover answer, 1 rejected target word, and 1 distractor (5 pts; supports 7-choose-5 chips or hand-typed recall)
  - Optional Part 5: Active sentence-writing lab with live cognate detection
  - Blind/Preview and Chips/Hand-Typed modes are locked before the drill begins; stage navigation stays hidden during linear drilling and unlocks on completion.
- **Non-Modal Split-Drawer Nuance Workbench**: 5-level discrete 2D spectrum plot (connotation × formality, colorblind-safe dual color + shape encoding), live sentence swap sandbox (`1`–`4` hotkeys), comparison matrix with click-any-word lookup, and optional BYOK follow-up Q&A.
- **Meara Stratified Self-Calibration**: 50-word random draw from an 80-real + 20-pseudoword pool, high-band 4-item spot check, false-alarm validity guard (>30%), Wilson 95% confidence interval + PAV monotonic smoothing (no fabricated vocabulary-size numbers).
- **FSRS Spaced Repetition & Offline Quick Review**: Deterministic replay from local IndexedDB attempt logs, same-day deduplication, first-encounter anchoring, rolling 2–3 set dynamic band advice, and zero-API offline quick review rotating sentences across sets and parts.
- **Offline EN-ZH Click-to-Lookup**: 4-tier lookup (active/library sets → lazy-loaded 20.7k-word offline EN-ZH dictionary derived from BSD-3-Clause [english-vocabulary](./THIRD_PARTY_NOTICES.md) → 3.5s timeout remote fallback → Youdao / Cambridge links).
- **4-Protocol BYOK & Zero-API Prompt Import**: Supports OpenAI-compatible, Gemini native, Anthropic native, and local Ollama protocols, plus built-in Prompt copying and manual JSON import (`jsonrepair` + Zod + semantic validation).

## Local Development

```bash
npm install
npm run dev      # Start local dev server at http://127.0.0.1:5173/
npm run test     # Run Vitest unit tests
npm run build    # TypeScript check + production build
```

## Sharing a Demo

### Option 1: Standalone Zero-Install Demo Bundle
```bash
npm run package:demo
```
Builds the static app and packages `release/LexiCraft-Demo.zip` (excluded from Git via `.gitignore`):
- **Windows**: Unzip and double-click `双击启动-LexiCraft.bat` (powered by built-in PowerShell user-mode `TcpListener` on `127.0.0.1` — no Node.js or Python installation required).
- **macOS**: Unzip and double-click `start-demo.command` (uses built-in `python3`).

### Option 2: GitHub Pages & Mobile Offline PWA
A GitHub Actions workflow is included at [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml). Push to `main` and enable **Settings → Pages → Build and deployment → GitHub Actions** to publish a static demo URL.
- **Android / iOS Offline Install (PWA)**: Open the published URL once in Chrome/Edge (Android) or Safari (iOS) and choose **Install app / Add to Home Screen** — all 6 built-in sets, fonts, and the 20.7k offline EN-ZH dictionary are precached for full offline use.

### Option 3: Standalone Offline Android `.apk` (Built via GitHub Actions)
A Capacitor Android project (`android/`) and workflow ([`.github/workflows/build-android-apk.yml`](./.github/workflows/build-android-apk.yml)) are included:
- Every push to `main` (or manual **Actions → Build LexiCraft Android APK → Run workflow**) compiles a self-contained, 100% offline `LexiCraft-Android-Demo.apk` (bundled with all 6 built-in sets, local fonts, and the 20.7k EN-ZH offline dictionary — no Android Studio required locally).
- Download `LexiCraft-Android-Demo-APK` from the workflow's **Artifacts** section and install directly on Android 8.0+.

## Local Data & Privacy
- **Zero Backend Database**: All attempt logs, custom sets, and dictionary cache entries stay in each user's local browser IndexedDB; wordbook and UI preferences stay in `localStorage`. Each tester has a completely isolated local state.
- **API Key Isolation**: API keys default to `sessionStorage` (cleared when the tab closes) and are excluded from JSON backup exports.
- **One-Click Reset**: Testers can wipe local progress anytime via **AI 出题 → 备份 → 清空本地数据** (API keys are preserved).
