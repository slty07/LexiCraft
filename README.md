# LexiCraft

> [!CAUTION]
> **声明 / Disclaimer**
> 本项目仅为个人学习与测试演示原型（Prototype / Demo），**未处于持续维护状态（Unmaintained）**，亦**未经专业安全审计（Not Security-Audited）**。**严禁直接用于任何生产环境（Do Not Use in Production）**，亦请勿在公共部署或不可信环境中输入高权限 API Key 或敏感业务数据。

面向高阶英文阅读词汇的本地优先（Local-First）训练应用，涵盖词义识别、语境与感情色彩对照、固定搭配边界、4+1 语篇完形、近义辨析工作台、Meara 分层自检与 FSRS 间隔复习。

## 核心能力
- **6 套内置 22 分制精编题组**（零 API 开箱即用，覆盖 Band 1 B1 → Band 4 C2/GRE 共 30 个目标词）
- **四阶防盲选设计 + 开练模式锁**：Part 1 选义 → Part 2 语境多空对照 → Part 3 搭配多空对照 → Part 4 `4+1` 完形（支持 7 选 5 芯片 / 手打主动提取）→ 可选 Part 5 语境造句
- **非模态右侧近义辨析工作台**：5 级离散 2D 语感谱、句中替换试炼、四词多维对比矩阵、工作台内点词查义
- **Meara 词汇表自检定级**：80 真词 + 20 仿真伪词抽池、高档 4 题抽查、Wilson 95% 区间与 PAV 单调平滑
- **FSRS 间隔记忆与零 API 离线速刷**：本地 IndexedDB 持久化作答日志、跨题组轮换原句、动态升降档建议
- **4 协议 BYOK & 零 API Prompt 导入**：支持 OpenAI 兼容 / Gemini 原生 / Anthropic 原生 / 本地 Ollama，亦支持复制 Prompt 外部生成后粘贴 JSON 导入

## 本地开发

```bash
npm install
npm run dev      # http://127.0.0.1:5173/
npm run test     # 运行 Vitest 单元测试
npm run build    # TypeScript 检查 + 生产构建
```

## 给同学分发测试 Demo（两种方式）

### 方式一：本地免安装傻瓜版（发压缩包）
```bash
npm run package:demo
```
产物位于 `release/LexiCraft-Demo.zip`（已加入 `.gitignore`，不进 Git 仓库）。同学解压后：
- **Windows**：直接双击 `双击启动-LexiCraft.bat`（基于系统自带 PowerShell，无需安装 Node.js 或 Python），自动在浏览器打开 `http://127.0.0.1:4173/`。
- **macOS**：双击 `start-demo.command`。

### 方式二：GitHub Pages 在线直链
仓库内置 `.github/workflows/deploy-pages.yml`。将本仓库推送至 GitHub 并在 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**，即可自动发布 HTTPS 在线 Demo 链接。

## 数据与隐私控制
- **零后端数据库**：所有作答记录、自定义题组、词典缓存存储在用户各自浏览器的 IndexedDB，生词本与偏好存储在 `localStorage`，多人测试完全隔离。
- **密钥隔离**：API Key 默认仅保存在当前标签页的 `sessionStorage`，整库备份 JSON 默认绝不包含任何密钥。
- **一键重置**：可在应用内 `AI 出题 → 备份 → 清空本地数据` 一键复原初始测试状态（保留 API Key）。
