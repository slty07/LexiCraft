import type { DifficultyBand } from '@/schemas/vocabSet';

export interface CalibrationWordItem {
  id: string;
  word: string;
  band: DifficultyBand | 'pseudo';
  pos: string;
  zhGloss: string; // "" for pseudowords
}

/**
 * 80 curated real reading anchor words (20 per band across band1..band4)
 * + 20 verified non-word English-like pseudowords (Meara Yes/No calibration design).
 * Drawn randomly (10 per band + 10 pseudo = 50 items) on each test session to avoid repeat memorization.
 */
export const CALIBRATION_REAL_WORDS: CalibrationWordItem[] = [
  // --- Band 1 (B1 核心阅读 · 20 words) ---
  { id: 'c_b1_01', word: 'adapt', band: 'band1', pos: 'v.', zhGloss: '适应；调整' },
  { id: 'c_b1_02', word: 'barrier', band: 'band1', pos: 'n.', zhGloss: '障碍；壁垒' },
  { id: 'c_b1_03', word: 'decline', band: 'band1', pos: 'v./n.', zhGloss: '下降；婉拒' },
  { id: 'c_b1_04', word: 'emerge', band: 'band1', pos: 'v.', zhGloss: '出现；浮现' },
  { id: 'c_b1_05', word: 'maintain', band: 'band1', pos: 'v.', zhGloss: '维持；主张' },
  { id: 'c_b1_06', word: 'reveal', band: 'band1', pos: 'v.', zhGloss: '揭示；透露' },
  { id: 'c_b1_07', word: 'sustain', band: 'band1', pos: 'v.', zhGloss: '维持；承受' },
  { id: 'c_b1_08', word: 'expand', band: 'band1', pos: 'v.', zhGloss: '扩大；拓展' },
  { id: 'c_b1_09', word: 'reliable', band: 'band1', pos: 'adj.', zhGloss: '可靠的；可信赖的' },
  { id: 'c_b1_10', word: 'contrast', band: 'band1', pos: 'n./v.', zhGloss: '对比；反差' },
  { id: 'c_b1_11', word: 'domestic', band: 'band1', pos: 'adj.', zhGloss: '国内的；家庭的' },
  { id: 'c_b1_12', word: 'confirm', band: 'band1', pos: 'v.', zhGloss: '证实；确认' },
  { id: 'c_b1_13', word: 'outcome', band: 'band1', pos: 'n.', zhGloss: '结果；后果' },
  { id: 'c_b1_14', word: 'promote', band: 'band1', pos: 'v.', zhGloss: '促进；推广' },
  { id: 'c_b1_15', word: 'shortage', band: 'band1', pos: 'n.', zhGloss: '短缺；不足' },
  { id: 'c_b1_16', word: 'urban', band: 'band1', pos: 'adj.', zhGloss: '城市的；都市的' },
  { id: 'c_b1_17', word: 'witness', band: 'band1', pos: 'v./n.', zhGloss: '目击；见证人' },
  { id: 'c_b1_18', word: 'assess', band: 'band1', pos: 'v.', zhGloss: '评估；评定' },
  { id: 'c_b1_19', word: 'restore', band: 'band1', pos: 'v.', zhGloss: '恢复；修复' },
  { id: 'c_b1_20', word: 'urgent', band: 'band1', pos: 'adj.', zhGloss: '紧迫的；急切的' },

  // --- Band 2 (B2 进阶阅读 · 六级 / 雅思 6.5 · 20 words) ---
  { id: 'c_b2_01', word: 'allocate', band: 'band2', pos: 'v.', zhGloss: '分配；划拨' },
  { id: 'c_b2_02', word: 'coherent', band: 'band2', pos: 'adj.', zhGloss: '连贯一致的；有条理的' },
  { id: 'c_b2_03', word: 'diminish', band: 'band2', pos: 'v.', zhGloss: '减少；削弱' },
  { id: 'c_b2_04', word: 'foster', band: 'band2', pos: 'v.', zhGloss: '培养；促进' },
  { id: 'c_b2_05', word: 'incentive', band: 'band2', pos: 'n.', zhGloss: '激励；诱因' },
  { id: 'c_b2_06', word: 'subtle', band: 'band2', pos: 'adj.', zhGloss: '隐微精妙的；不易察觉的' },
  { id: 'c_b2_07', word: 'undermine', band: 'band2', pos: 'v.', zhGloss: '暗中破坏；逐渐削弱' },
  { id: 'c_b2_08', word: 'viable', band: 'band2', pos: 'adj.', zhGloss: '切实可行的；能存活的' },
  { id: 'c_b2_09', word: 'compelling', band: 'band2', pos: 'adj.', zhGloss: '极具说服力的；引人入胜的' },
  { id: 'c_b2_10', word: 'deteriorate', band: 'band2', pos: 'v.', zhGloss: '恶化；退化' },
  { id: 'c_b2_11', word: 'empirical', band: 'band2', pos: 'adj.', zhGloss: '实证的；经验主义的' },
  { id: 'c_b2_12', word: 'fluctuate', band: 'band2', pos: 'v.', zhGloss: '波动；起伏不定' },
  { id: 'c_b2_13', word: 'implicit', band: 'band2', pos: 'adj.', zhGloss: '含蓄的；隐含的' },
  { id: 'c_b2_14', word: 'notorious', band: 'band2', pos: 'adj.', zhGloss: '臭名昭著的；声名狼藉的' },
  { id: 'c_b2_15', word: 'plausible', band: 'band2', pos: 'adj.', zhGloss: '貌似有理的；可信的' },
  { id: 'c_b2_16', word: 'reluctant', band: 'band2', pos: 'adj.', zhGloss: '不情愿的；勉强的' },
  { id: 'c_b2_17', word: 'rigorous', band: 'band2', pos: 'adj.', zhGloss: '严谨的；严密的' },
  { id: 'c_b2_18', word: 'scarce', band: 'band2', pos: 'adj.', zhGloss: '稀缺的；匮乏的' },
  { id: 'c_b2_19', word: 'tangible', band: 'band2', pos: 'adj.', zhGloss: '有形的；切实可感的' },
  { id: 'c_b2_20', word: 'unprecedented', band: 'band2', pos: 'adj.', zhGloss: '史无前例的；空前的' },

  // --- Band 3 (C1 深度社论 · 外刊 / 雅思 7.5+ · 20 words) ---
  { id: 'c_b3_01', word: 'cursory', band: 'band3', pos: 'adj.', zhGloss: '仓促草率的；粗略的' },
  { id: 'c_b3_02', word: 'tenuous', band: 'band3', pos: 'adj.', zhGloss: '牵强薄弱的；站不住脚的' },
  { id: 'c_b3_03', word: 'bolster', band: 'band3', pos: 'v.', zhGloss: '巩固；支撑；提振' },
  { id: 'c_b3_04', word: 'mitigate', band: 'band3', pos: 'v.', zhGloss: '减轻；缓和（风险/损害）' },
  { id: 'c_b3_05', word: 'pervasive', band: 'band3', pos: 'adj.', zhGloss: '无孔不入的；广泛渗透的' },
  { id: 'c_b3_06', word: 'pragmatic', band: 'band3', pos: 'adj.', zhGloss: '务实的；实用主义的' },
  { id: 'c_b3_07', word: 'exacerbate', band: 'band3', pos: 'v.', zhGloss: '使恶化；加剧' },
  { id: 'c_b3_08', word: 'corroborate', band: 'band3', pos: 'v.', zhGloss: '佐证；证实' },
  { id: 'c_b3_09', word: 'ambivalent', band: 'band3', pos: 'adj.', zhGloss: '矛盾纠结的；爱恨交织的' },
  { id: 'c_b3_10', word: 'candid', band: 'band3', pos: 'adj.', zhGloss: '坦率的；直言不讳的' },
  { id: 'c_b3_11', word: 'disparate', band: 'band3', pos: 'adj.', zhGloss: '迥然不同的；毫无关联的' },
  { id: 'c_b3_12', word: 'ephemeral', band: 'band3', pos: 'adj.', zhGloss: '短暂易逝的；转瞬即逝的' },
  { id: 'c_b3_13', word: 'fastidious', band: 'band3', pos: 'adj.', zhGloss: '吹毛求疵的；极度挑剔的' },
  { id: 'c_b3_14', word: 'innocuous', band: 'band3', pos: 'adj.', zhGloss: '无害的；无关痛痒的' },
  { id: 'c_b3_15', word: 'ostensible', band: 'band3', pos: 'adj.', zhGloss: '表面上的；托辞的' },
  { id: 'c_b3_16', word: 'preclude', band: 'band3', pos: 'v.', zhGloss: '预先排除；使不可能' },
  { id: 'c_b3_17', word: 'reticent', band: 'band3', pos: 'adj.', zhGloss: '沉默寡言的；有保留的' },
  { id: 'c_b3_18', word: 'spurious', band: 'band3', pos: 'adj.', zhGloss: '伪造的；站不住脚的' },
  { id: 'c_b3_19', word: 'ubiquitous', band: 'band3', pos: 'adj.', zhGloss: '无处不在的；随处可见的' },
  { id: 'c_b3_20', word: 'vindicate', band: 'band3', pos: 'v.', zhGloss: '证明清白；证实有理' },

  // --- Band 4 (C2 / GRE 学术高阶 · 20 words) ---
  { id: 'c_b4_01', word: 'equivocal', band: 'band4', pos: 'adj.', zhGloss: '模棱两可的；含糊其辞的' },
  { id: 'c_b4_02', word: 'obsequious', band: 'band4', pos: 'adj.', zhGloss: '谄媚奉承的；低声下气的' },
  { id: 'c_b4_03', word: 'perfunctory', band: 'band4', pos: 'adj.', zhGloss: '敷衍了事的；走过场的' },
  { id: 'c_b4_04', word: 'recalcitrant', band: 'band4', pos: 'adj.', zhGloss: '桀骜不驯的；顽固不化的' },
  { id: 'c_b4_05', word: 'trenchant', band: 'band4', pos: 'adj.', zhGloss: '一针见血的；尖锐犀利的' },
  { id: 'c_b4_06', word: 'disingenuous', band: 'band4', pos: 'adj.', zhGloss: '虚伪不诚实的；装傻的' },
  { id: 'c_b4_07', word: 'laconic', band: 'band4', pos: 'adj.', zhGloss: '简短冷峻的；惜字如金的' },
  { id: 'c_b4_08', word: 'mercurial', band: 'band4', pos: 'adj.', zhGloss: '反复无常的；喜怒不定的' },
  { id: 'c_b4_09', word: 'abstruse', band: 'band4', pos: 'adj.', zhGloss: '深奥晦涩的；难懂的' },
  { id: 'c_b4_10', word: 'capricious', band: 'band4', pos: 'adj.', zhGloss: '任性多变的；难以捉摸的' },
  { id: 'c_b4_11', word: 'chicanery', band: 'band4', pos: 'n.', zhGloss: '诡计欺骗；法律狡辩' },
  { id: 'c_b4_12', word: 'enervate', band: 'band4', pos: 'v.', zhGloss: '使衰弱；削弱活力' },
  { id: 'c_b4_13', word: 'exculpate', band: 'band4', pos: 'v.', zhGloss: '开脱罪责；证明无罪' },
  { id: 'c_b4_14', word: 'garrulous', band: 'band4', pos: 'adj.', zhGloss: '喋喋不休的；饶舌的' },
  { id: 'c_b4_15', word: 'intransigent', band: 'band4', pos: 'adj.', zhGloss: '不妥协的；强硬固执的' },
  { id: 'c_b4_16', word: 'mendacious', band: 'band4', pos: 'adj.', zhGloss: '撒谎成性的；虚假的' },
  { id: 'c_b4_17', word: 'pellucid', band: 'band4', pos: 'adj.', zhGloss: '清澈透明的；明白易懂的' },
  { id: 'c_b4_18', word: 'pusillanimous', band: 'band4', pos: 'adj.', zhGloss: '怯懦胆小的；缺乏勇气的' },
  { id: 'c_b4_19', word: 'soporific', band: 'band4', pos: 'adj.', zhGloss: '催眠的；令人昏昏欲睡的' },
  { id: 'c_b4_20', word: 'venal', band: 'band4', pos: 'adj.', zhGloss: '唯利是图的；贪污受贿的' },
];

/**
 * 20 phonotactically English-like pseudowords verified NOT to be real English dictionary entries.
 * Used to detect over-reporting (False Alarm Rate) per Meara's Yes/No Vocabulary Test.
 */
export const CALIBRATION_PSEUDOWORDS: CalibrationWordItem[] = [
  { id: 'c_ps_01', word: 'blorify', band: 'pseudo', pos: 'v.', zhGloss: '' },
  { id: 'c_ps_02', word: 'dranvick', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_03', word: 'feltrid', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_04', word: 'glorvian', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_05', word: 'hasken', band: 'pseudo', pos: 'v.', zhGloss: '' },
  { id: 'c_ps_06', word: 'jolvic', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_07', word: 'krentish', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_08', word: 'lormant', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_09', word: 'melsive', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_10', word: 'norvail', band: 'pseudo', pos: 'v.', zhGloss: '' },
  { id: 'c_ps_11', word: 'plendic', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_12', word: 'quorvex', band: 'pseudo', pos: 'n.', zhGloss: '' },
  { id: 'c_ps_13', word: 'relvant', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_14', word: 'spervial', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_15', word: 'trondic', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_16', word: 'ulvian', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_17', word: 'vortish', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_18', word: 'wrelmic', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_19', word: 'zolvant', band: 'pseudo', pos: 'adj.', zhGloss: '' },
  { id: 'c_ps_20', word: 'prelidate', band: 'pseudo', pos: 'v.', zhGloss: '' },
];
