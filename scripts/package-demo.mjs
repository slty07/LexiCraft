import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const distDir = path.join(projectRoot, 'dist');
const releaseRoot = path.join(projectRoot, 'release');
const demoDir = path.join(releaseRoot, 'LexiCraft-Demo');
const demoAppDir = path.join(demoDir, 'app');
const zipPath = path.join(releaseRoot, 'LexiCraft-Demo.zip');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('Error: dist/index.html not found. Run "npm run build" first.');
  process.exit(1);
}

// 1. Recreate release/LexiCraft-Demo/app from dist/
fs.rmSync(demoDir, { recursive: true, force: true });
fs.mkdirSync(demoDir, { recursive: true });
fs.cpSync(distDir, demoAppDir, { recursive: true });

// 2. Zero-dependency Windows PowerShell 5.1 local HTTP server (pure user-mode TcpListener on 127.0.0.1)
const psServerScript = `\uFEFFparam(
  [switch]$NoBrowser,
  [int]$StartPort = 4173
)

$ErrorActionPreference = 'Stop'
$rootFull = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'app'))

if (-not (Test-Path (Join-Path $rootFull 'index.html'))) {
  Write-Host '[LexiCraft] Error: app/index.html not found.' -ForegroundColor Red
  exit 1
}

$mimeTypes = @{
  '.html'  = 'text/html; charset=utf-8'
  '.js'    = 'application/javascript; charset=utf-8'
  '.mjs'   = 'application/javascript; charset=utf-8'
  '.css'   = 'text/css; charset=utf-8'
  '.json'  = 'application/json; charset=utf-8'
  '.svg'   = 'image/svg+xml'
  '.png'   = 'image/png'
  '.jpg'   = 'image/jpeg'
  '.jpeg'  = 'image/jpeg'
  '.ico'   = 'image/x-icon'
  '.woff'  = 'font/woff'
  '.woff2' = 'font/woff2'
  '.txt'   = 'text/plain; charset=utf-8'
}

$listener = $null
$boundPort = $null

for ($p = $StartPort; $p -le 4199; $p++) {
  $candidate = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $p)
  try {
    $candidate.Start()
    $listener = $candidate
    $boundPort = $p
    break
  } catch {
    try { $candidate.Stop() } catch {}
  }
}

if (-not $listener) {
  Write-Host '[LexiCraft] Failed to bind a local port (4173-4199).' -ForegroundColor Red
  exit 1
}

$url = "http://127.0.0.1:$boundPort/"
Write-Host ''
Write-Host '==================================================' -ForegroundColor Cyan
Write-Host "  LexiCraft Demo is running at: $url" -ForegroundColor Green
Write-Host '  Local-first mode: all progress stays in your browser.' -ForegroundColor Gray
Write-Host '  Keep this window open while practicing (Ctrl+C to stop).' -ForegroundColor Yellow
Write-Host '==================================================' -ForegroundColor Cyan
Write-Host ''

if (-not $NoBrowser) {
  Start-Process $url
}

function Send-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$Body,
    [bool]$HeadOnly
  )
  $len = if ($Body) { $Body.Length } else { 0 }
  $headerStr = "HTTP/1.1 $StatusCode $StatusText\`r\`nContent-Type: $ContentType\`r\`nContent-Length: $len\`r\`nConnection: close\`r\`n\`r\`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerStr)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if (-not $HeadOnly -and $len -gt 0) {
    $Stream.Write($Body, 0, $len)
  }
  $Stream.Flush()
}

$safePrefix = $rootFull.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 5000
      $client.SendTimeout = 10000
      $stream = $client.GetStream()
      $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) { continue }

      # Drain HTTP request headers until blank line
      while ($true) {
        $line = $reader.ReadLine()
        if ($null -eq $line -or $line.Length -eq 0) { break }
      }

      $parts = $requestLine.Split(' ')
      $method = if ($parts.Length -ge 1) { $parts[0].ToUpperInvariant() } else { 'GET' }
      $rawTarget = if ($parts.Length -ge 2) { $parts[1] } else { '/' }

      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        $msg = [System.Text.Encoding]::UTF8.GetBytes('Method Not Allowed')
        Send-HttpResponse -Stream $stream -StatusCode 405 -StatusText 'Method Not Allowed' -ContentType 'text/plain; charset=utf-8' -Body $msg -HeadOnly $false
        continue
      }

      $pathOnly = $rawTarget.Split('?')[0]
      $decodedPath = [System.Uri]::UnescapeDataString($pathOnly)
      if ([string]::IsNullOrEmpty($decodedPath) -or $decodedPath -eq '/') {
        $relPath = 'index.html'
      } else {
        $relPath = $decodedPath.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
      }

      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $rootFull $relPath))
      if (($fullPath -ne $rootFull) -and (-not $fullPath.StartsWith($safePrefix, [System.StringComparison]::OrdinalIgnoreCase))) {
        $msg = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
        Send-HttpResponse -Stream $stream -StatusCode 403 -StatusText 'Forbidden' -ContentType 'text/plain; charset=utf-8' -Body $msg -HeadOnly ($method -eq 'HEAD')
        continue
      }

      if (-not (Test-Path $fullPath -PathType Leaf)) {
        if ([string]::IsNullOrEmpty([System.IO.Path]::GetExtension($fullPath))) {
          $fullPath = Join-Path $rootFull 'index.html'
        } else {
          $msg = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
          Send-HttpResponse -Stream $stream -StatusCode 404 -StatusText 'Not Found' -ContentType 'text/plain; charset=utf-8' -Body $msg -HeadOnly ($method -eq 'HEAD')
          continue
        }
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $contentType = $mimeTypes[$ext]
      if (-not $contentType) { $contentType = 'application/octet-stream' }

      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      Send-HttpResponse -Stream $stream -StatusCode 200 -StatusText 'OK' -ContentType $contentType -Body $bytes -HeadOnly ($method -eq 'HEAD')
    } catch {
      # Ignore client disconnects or aborted sockets
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
`;

fs.writeFileSync(path.join(demoDir, 'app-server.ps1'), psServerScript, 'utf8');

// 3. Foolproof Windows launcher (.bat)
const batScript = `@echo off
chcp 65001 >nul
title LexiCraft Reading Vocabulary Demo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app-server.ps1"
if errorlevel 1 (
  echo.
  echo Failed to start LexiCraft Demo. Press any key to exit...
  pause >nul
)
`;

fs.writeFileSync(path.join(demoDir, '双击启动-LexiCraft.bat'), batScript, 'utf8');

// 4. macOS / Linux launcher (.command)
const macScript = `#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=4173
URL="http://127.0.0.1:\${PORT}/"

echo "=================================================="
echo "  LexiCraft Demo: \${URL}"
echo "  Keep this terminal open while practicing (Ctrl+C to quit)."
echo "=================================================="

(sleep 1 && (open "\${URL}" 2>/dev/null || xdg-open "\${URL}" 2>/dev/null || true)) &
exec python3 -m http.server "\${PORT}" --bind 127.0.0.1 --directory "\${DIR}/app"
`;

const macLauncherPath = path.join(demoDir, 'start-demo.command');
fs.writeFileSync(macLauncherPath, macScript, 'utf8');
try {
  fs.chmodSync(macLauncherPath, 0o755);
} catch {
  // Windows ignores POSIX chmod
}

// 5. Concise quickstart README for classmates
const readmeTxt = `LexiCraft 测试版（免安装傻瓜版）
====================================

1. 如何打开
   - Windows：解压整个文件夹后，直接双击「双击启动-LexiCraft.bat」，浏览器会自动打开练习页面（无需安装 Node.js 或 Python）。
   - macOS：双击「start-demo.command」（首次可能需右键 -> 打开）。
   - 练习期间请保持弹出的黑色终端窗口打开，用完按 Ctrl+C 或直接关掉窗口即可。

2. 免 API 即可体验全部核心功能
   - 内置 6 套精编 22 分制题组，覆盖 B1 / B2 / C1 / C2(GRE) 全部 4 个难度档位（顶栏「题组库」切换）。
   - 顶栏「自检定级」：50 秒词汇表分层快测，自动推荐合适档位。
   - Part 2 / Part 3 提交任意一组后，可点开右侧「辨析工作台」体验 2D 语感谱与句中替换试炼。
   - 顶栏「到期速刷」：零 API 离线间隔复习。
   - 任意英文单词均可直接点击查义、听发音、加入生词本。

3. 如需体验 AI 出题（可选）
   - 点击顶栏「AI 出题 -> 接口」，支持 OpenAI 兼容 / Gemini 原生 / Anthropic 原生 / Ollama。
   - 没有 API Key 也可以在「生成」页复制内置 Prompt 交给网页端大模型，再切到「导入 JSON」粘贴导入。

4. 数据存储与重置
   - 所有练习记录、生词本与记忆排期仅保存在你自己的浏览器本地，彼此完全隔离。
   - 想重新从零测试时，可在「AI 出题 -> 备份」点击「清空本地数据」。
`;

fs.writeFileSync(path.join(demoDir, '给同学的使用说明.txt'), readmeTxt, 'utf8');

// 6. Compress into release/LexiCraft-Demo.zip on Windows (or skip with hint on non-Windows)
fs.rmSync(zipPath, { force: true });
if (process.platform === 'win32') {
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${demoDir.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit' },
  );
  const zipSizeKb = Math.round(fs.statSync(zipPath).size / 1024);
  console.log(`\n[package:demo] Ready: ${demoDir}`);
  console.log(`[package:demo] Zip:   ${zipPath} (${zipSizeKb} KB)`);
} else {
  console.log(`\n[package:demo] Ready: ${demoDir}`);
}
