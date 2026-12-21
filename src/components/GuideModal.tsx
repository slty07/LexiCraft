import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import {
  BookOpen,
  CalendarClock,
  HelpCircle,
  Keyboard,
  ShieldCheck,
  X,
} from 'lucide-react';

interface GuideModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_ROWS = [
  { key: '1 – 4', desc: 'Part 1 选义 / Part 2–3 填当前空 / 焦点在工作台时实时替换候选词 / 自检评分' },
  { key: 'Enter', desc: '开练遮罩开始 / 提交当前对照组 / 本节看完解析后进入下一节 / 速刷下一词' },
  { key: 'N', desc: '在 Part 2 / Part 3 快速展开或收起右侧近义辨析工作台' },
  { key: 'Backspace', desc: '词汇表自检时撤回上一词重新评定' },
  { key: 'Esc', desc: '分层关闭：先关顶层查词卡，再关工作台或弹窗' },
  { key: '点击单词', desc: '题干、选项、短文与工作台内任意英文词均可点开查词、发音与收藏' },
];

export function GuideModal({ open, onOpenChange }: GuideModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-40 flex h-[86dvh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border outline-none"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--ink-primary)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between border-b px-4 sm:px-6 py-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-2.5">
              <HelpCircle className="h-5 w-5" />
              <Dialog.Title className="font-editorial text-xl font-semibold">
                LexiCraft 使用指南
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label="关闭使用指南"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <Tabs.Root defaultValue="drills" className="flex flex-1 flex-col min-h-0">
            <Tabs.List
              className="flex gap-1 overflow-x-auto border-b px-4 sm:px-6 pt-2"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-paper)' }}
            >
              {[
                { id: 'drills', label: '题型与模式', icon: BookOpen },
                { id: 'memory', label: '定级与复习', icon: CalendarClock },
                { id: 'ai', label: 'AI 与数据安全', icon: ShieldCheck },
                { id: 'shortcuts', label: '快捷键', icon: Keyboard },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <Tabs.Trigger
                    key={t.id}
                    value={t.id}
                    className="inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer data-[state=active]:border-[var(--ink-primary)] data-[state=inactive]:border-transparent"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                  </Tabs.Trigger>
                );
              })}
            </Tabs.List>

            {/* TAB 1: DRILLS & WORKBENCH */}
            <Tabs.Content value="drills" className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs zh-rationale">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">四阶防盲选题组（22 分制）</h3>
                <ul className="list-disc pl-5 space-y-1.5" style={{ color: 'var(--ink-secondary)' }}>
                  <li>
                    <strong style={{ color: 'var(--ink-primary)' }}>Part 01 近义选义（5 分）</strong>：从 4 个英文核心释义中定位词义，每道题均给出全部 4 个选项的逐项辨析。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--ink-primary)' }}>Part 02 语境多空对照（6 分）</strong>：3 组 × 4 词配 2 空（剩 2 词不用）。目标词只在其中 1 空成立，在另一空反而为陷阱，彻底杜绝“认出目标词就盲选”。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--ink-primary)' }}>Part 03 搭配多空对照（6 分）</strong>：2 组 × 4 动词配 3 个地道宾语框架（剩 1 词不用），检验动宾与固定搭配边界。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--ink-primary)' }}>Part 04 短文完形 4+1（5 分）</strong>：7 词库填 5 空，其中 4 空填本组目标词、1 空为前两节辨析池回流词；剩余 1 个目标词与 1 个干扰词全文无处可放，提交后揭晓排除原因。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--ink-primary)' }}>Part 05 语境造句（可选）</strong>：在结算页任选 1–2 个目标词造句，本地实时校验词形使用，支持 BYOK 精批或一键复制批改 Prompt。
                  </li>
                </ul>
              </section>

              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <h3 className="text-sm font-semibold">开练前模式锁定与线性推进</h3>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  每次开练前需先选定「盲刷 / 带词卡预习」与「7 选 5 芯片 / 手打主动提取」，开始后锁定不可中途切换。做题期间阶段导航栏隐藏以防剧透，完成每节后可安心阅读全部解析，点击底部按钮或按 Enter 进入下一节；进入结算页后解锁 01–05 导航自由回看。手打模式下，若拼写仅差 1 字母或填写原形未变形，会给予「拼写近似 / 词形提示」0.5 分。
                </p>
              </section>

              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <h3 className="text-sm font-semibold">近义辨析工作台与双编码视觉</h3>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  Part 2 / Part 3 提交任意一组后，可打开右侧非模态分栏工作台（不遮挡左侧做题区）。工作台内置 5 级离散 2D 语感谱（感情色彩 × 正式度）、句中替换试炼与四词对比矩阵。
                </p>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  对错反馈（松绿 ✓ / 琥珀 ~ / 绯红 ✗）与感情色彩（李紫贬义 / 暖灰中性 / 靛蓝褒义，配合实心点 ●、空心环 ○、短横 — 双编码）严格分离，避免语义冲突并兼顾色觉无障碍。
                </p>
              </section>

              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <h3 className="text-sm font-semibold">生词本批量规划</h3>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  在生词本多选词汇后，系统会自动合并同源词，并依据本地同池对照记录（或可选 AI 判定）把近义词聚类路由为「近义专练（仅 Part 2 + Part 3）」，其余语义不相关词汇自动拆成每批 5 词的标准 4 阶题组。
                </p>
              </section>
            </Tabs.Content>

            {/* TAB 2: CALIBRATION & FSRS */}
            <Tabs.Content value="memory" className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs zh-rationale">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Meara 词汇表自检定级原理</h3>
                <ul className="list-disc pl-5 space-y-1.5" style={{ color: 'var(--ink-secondary)' }}>
                  <li>从 80 个分层真词（Band 1 B1 → Band 4 C2/GRE）+ 20 个仿真伪词中随机抽取 50 词，避免重测靠记忆作答。</li>
                  <li>伪词误报率超过 30% 会自动判定本次自检无效并提示复测。</li>
                  <li>对高档位标为“秒认”的词抽取最多 4 题做中文释义核验，仅下调高估档位，不误伤基础档。</li>
                  <li>报告图将 Wilson 95% 置信区间严格画在“稳固掌握”段上，叠加“模糊余量”与 PAV 保序平滑值，并推荐首次跌破 70% 的 ZPD 档位（不换算虚构词汇量数字）。</li>
                </ul>
              </section>

              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <h3 className="text-sm font-semibold">FSRS 长期记忆与动态调档</h3>
                <ul className="list-disc pl-5 space-y-1.5" style={{ color: 'var(--ink-secondary)' }}>
                  <li>所有作答事件按条目持久化在本地 IndexedDB，由 FSRS 算法实时回算每个词的下次复习排期。</li>
                  <li>同一题组内采用「首答锚定、后续只降级不升级」规则；首次接触的新词评分上限锁为 Good，防止虚高间隔。</li>
                  <li>同一自然日内既做速刷又做新题组时，按 (词, 日) 只计当天首次有效复习，避免重复刷新稳定度。</li>
                  <li>离线到期速刷无需 API，自动跨题组与多题型轮换原句；手打全对记 Good、近似记 Hard、四选一答对最高记 Hard。</li>
                  <li>累计完成 2 组以上完整题组后，结算页按最近 2–3 组移动平均正确率（&gt;85% 升档 / &lt;55% 降档）给出动态调档建议；AI 出题会自动混入 1–2 个到期复习词，并排除最近 150 个已稳固掌握词。</li>
                </ul>
              </section>
            </Tabs.Content>

            {/* TAB 3: AI & DATA PRIVACY */}
            <Tabs.Content value="ai" className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs zh-rationale">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">BYOK 与零 API 双通道</h3>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  支持 4 种协议形式：OpenAI 兼容（OpenAI / OpenRouter / DeepSeek / 硅基流动 / 中转站）、Gemini 原生、Anthropic 原生（Messages API）与本地 Ollama。在接口配置页默认仅展示核心参数，最大 Tokens、超时、JSON 模式、推理模型开关与本地 CORS 代理收于「高级」折叠区。生成结果经过结构与语义双层校验，出错时自动回传精确错误并修复 1 次。
                </p>
                <p style={{ color: 'var(--ink-secondary)' }}>
                  若无 API Key，可直接点击「复制 Prompt」交给任意网页版大模型，再把返回的 JSON 粘贴至「导入 JSON」（自动经 jsonrepair 修复 Markdown 围栏与尾逗号，支持标准 4 阶与近义专练双模板）。
                </p>
              </section>

              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <h3 className="text-sm font-semibold">CORS 代理与本地隐私</h3>
                <ul className="list-disc pl-5 space-y-1.5" style={{ color: 'var(--ink-secondary)' }}>
                  <li>API Key 默认仅保存在当前标签页的 <code>sessionStorage</code> 中，关闭标签页即销毁；如需长期保留可手动勾选持久化到本机 <code>localStorage</code>。</li>
                  <li>「整库备份」导出题组、生词本、作答日志与定级记录，默认绝不包含任何 API Key。</li>
                  <li>本地开发代理 <code>/__llm_proxy</code> 仅在 <code>npm run dev / preview</code> 下生效，用于解决部分服务商 CORS 拦截，已启用同源 Origin 与私网 SSRF 拦截；纯静态部署时请使用原生支持 CORS 的接口（如 Gemini / OpenRouter）。</li>
                </ul>
              </section>
            </Tabs.Content>

            {/* TAB 4: SHORTCUTS */}
            <Tabs.Content value="shortcuts" className="flex-1 overflow-y-auto px-6 py-5">
              <div
                className="divide-y rounded-xl border overflow-hidden"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {SHORTCUT_ROWS.map((row) => (
                  <div
                    key={row.key}
                    className="flex items-start justify-between gap-4 px-4 py-3 text-xs"
                    style={{ backgroundColor: 'var(--bg-paper)' }}
                  >
                    <kbd
                      className="shrink-0 rounded-md border px-2 py-0.5 font-mono-code text-[11px] font-medium"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      {row.key}
                    </kbd>
                    <span className="flex-1 text-right zh-rationale" style={{ color: 'var(--ink-secondary)' }}>
                      {row.desc}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                光标位于输入框或 Prompt 编辑器内时，数字与字母快捷键会自动暂停，避免干扰打字。
              </p>
            </Tabs.Content>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
