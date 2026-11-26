// 惰性演奏时间线：不展开全曲，按“源谱规模”建立长度 / 前缀和元数据，
// 用二分 + 逐层定位在 O(树深 × log(兄弟节点数) + 反复遍数) 内取任意演奏位置。
//
// 内存特征：只为每个源节点 / 每层节点数组保存 O(1) 元数据（WeakMap 随 Score 回收），
// 不生成最多 100 万个 PerfEvent；PerfEvent 只在读取某一页 / 渲染顺序栏窗口时按需创建。

import { MAX_EVENTS } from './parse';
import type { LoopMarks, LoopRange, PerfEvent, Score, ScoreNode } from './types';

/** occId 与演奏下标一一对应：occ-N 即第 N 个下标（N 从 0 开始），旧版持久化标记同样兼容 */
export const OCC_PREFIX = 'occ-';
export const occIdFor = (index: number): string => `${OCC_PREFIX}${index}`;

/** 把 occ-N 还原成下标；非法 / 越界返回 null（不依赖全量事件枚举） */
export function parseOccId(occId: string | null | undefined, total: number): number | null {
  if (typeof occId !== 'string' || !occId.startsWith(OCC_PREFIX)) return null;
  const rest = occId.slice(OCC_PREFIX.length);
  if (!/^\d+$/.test(rest)) return null;
  const n = Number(rest);
  if (!Number.isSafeInteger(n) || n < 0 || n >= total) return null;
  return n;
}

export interface Timeline {
  /** 演奏位置总数（已校验 ≤ MAX_EVENTS） */
  readonly total: number;
  /** 随机读取第 index 个演奏事件（含正确的小节号与各层遍次 / 尾句） */
  getEvent(index: number): PerfEvent;
  /** occId -> 下标；不存在 / 已越界返回 null */
  indexOfOccId(occId: string | null | undefined): number | null;
  hasOccId(occId: string | null | undefined): boolean;
  /** 由两个循环标记直接按下标解析闭区间，顺序反了自动归一化；任一标记缺失 / 失效 => null */
  resolveRange(marks: LoopMarks): LoopRange | null;
}

/** 长度计算用的“溢出哨兵”：真实长度超过 MAX_EVENTS 后记为 CAP，避免大数乘法 / Infinity 扩散 */
const CAP = MAX_EVENTS + 1;

function capAdd(a: number, b: number): number {
  if (a >= CAP || b >= CAP) return CAP;
  const r = a + b;
  return r > MAX_EVENTS ? CAP : r;
}

function capMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  if (a >= CAP || b >= CAP) return CAP;
  const r = a * b;
  if (!Number.isFinite(r) || r > MAX_EVENTS) return CAP;
  return r;
}

export function eventsLimitError(): Error {
  return new Error(
    `演奏位置总数超过上限 ${MAX_EVENTS.toLocaleString('en-US')}（100 万）：` +
      '请减小反复段 times、嵌套反复层数或各遍尾句长度后再应用。当前原谱、页码与循环均保持不变。',
  );
}

class LazyTimeline implements Timeline {
  readonly total: number;
  private readonly score: Score;
  private readonly nodeLen = new WeakMap<ScoreNode, number>();
  private readonly listPrefix = new WeakMap<ScoreNode[], number[]>();

  constructor(score: Score) {
    this.score = score;
    const total = this.listLength(score.body);
    if (total === 0) {
      throw new Error('展开结果为空：谱中没有可演奏的小节。');
    }
    if (total > MAX_EVENTS) {
      throw eventsLimitError();
    }
    this.total = total;
  }

  /** 单个节点贡献的演奏位置数：小节=1；反复=times×主体长度 + 各遍对应尾句长度之和 */
  private nodeLength(node: ScoreNode): number {
    const cached = this.nodeLen.get(node);
    if (cached !== undefined) return cached;

    let len: number;
    if (node.kind === 'measure') {
      len = 1;
    } else {
      len = capMul(node.times, this.listLength(node.body));
      // 注意：不同遍的尾句长度可以不同，必须逐遍累加其尾句自身长度
      for (let pass = 1; pass <= node.times; pass += 1) {
        const ending = node.endings.find((e) => e.passes.includes(pass));
        if (ending) len = capAdd(len, this.listLength(ending.body));
      }
    }
    this.nodeLen.set(node, len);
    return len;
  }

  /** 节点数组的前缀和，pref[i] = 前 i 个节点的总长度（O(节点数) 内存，只建一次） */
  private listPrefixSum(nodes: ScoreNode[]): number[] {
    const cached = this.listPrefix.get(nodes);
    if (cached) return cached;

    const pref = new Array<number>(nodes.length + 1);
    pref[0] = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      pref[i + 1] = capAdd(pref[i], this.nodeLength(nodes[i]));
    }
    this.listPrefix.set(nodes, pref);
    return pref;
  }

  private listLength(nodes: ScoreNode[]): number {
    const pref = this.listPrefixSum(nodes);
    return pref[nodes.length];
  }

  /** 在前缀和上二分：找到包含 listIndex 的节点，并返回减去前面节点后的局部下标 */
  private locateNode(
    nodes: ScoreNode[],
    listIndex: number,
  ): { node: ScoreNode; localIndex: number } {
    const pref = this.listPrefixSum(nodes);
    let lo = 0;
    let hi = nodes.length; // pref 下标，最大可取 nodes.length
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pref[mid] <= listIndex) lo = mid;
      else hi = mid - 1;
    }
    if (lo >= nodes.length) {
      // 正常情况下不会发生：调用方保证 listIndex < 本层总长度
      throw new RangeError(`演奏位置定位失败：下标 ${listIndex} 超出本层范围。`);
    }
    return { node: nodes[lo], localIndex: listIndex - pref[lo] };
  }

  private eventInList(nodes: ScoreNode[], listIndex: number, path: PerfEvent['path']): PerfEvent {
    const { node, localIndex } = this.locateNode(nodes, listIndex);

    if (node.kind === 'measure') {
      // index / occId 由 getEvent 入口按绝对下标统一回填
      return {
        occId: '',
        index: -1,
        nodeId: node.id,
        measureNo: node.no,
        autoNo: node.autoNo,
        label: node.label,
        notes: node.notes,
        path,
      };
    }

    // 反复段：按“第 p 遍主体 -> 第 p 遍尾句（如有，长度各遍可能不同）”切分，
    // 只用预计算长度做减法，不逐个枚举事件。
    let offset = localIndex;
    for (let pass = 1; pass <= node.times; pass += 1) {
      const layerBase = {
        repeatId: node.id,
        label: node.label,
        pass,
        times: node.times,
      };

      const bodyLen = this.listLength(node.body);
      if (offset < bodyLen) {
        return this.eventInList(node.body, offset, [
          ...path,
          { ...layerBase, endingLabel: null },
        ]);
      }
      offset -= bodyLen;

      const ending = node.endings.find((e) => e.passes.includes(pass));
      if (ending) {
        const endingLen = this.listLength(ending.body);
        if (offset < endingLen) {
          return this.eventInList(ending.body, offset, [
            ...path,
            { ...layerBase, endingLabel: ending.label },
          ]);
        }
        offset -= endingLen;
      }
    }

    throw new RangeError(`演奏位置定位失败：反复段 ${node.label} 内找不到对应事件。`);
  }

  getEvent(index: number): PerfEvent {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.total) {
      throw new RangeError(`演奏位置 ${index + 1} 超出范围 1–${this.total}。`);
    }
    const ev = this.eventInList(this.score.body, index, []);
    ev.index = index;
    ev.occId = occIdFor(index);
    return ev;
  }

  indexOfOccId(occId: string | null | undefined): number | null {
    return parseOccId(occId, this.total);
  }

  hasOccId(occId: string | null | undefined): boolean {
    return this.indexOfOccId(occId) !== null;
  }

  resolveRange(marks: LoopMarks): LoopRange | null {
    const start = this.indexOfOccId(marks.startOccId);
    const end = this.indexOfOccId(marks.endOccId);
    if (start === null || end === null) return null;
    const startIndex = Math.min(start, end);
    const endIndex = Math.max(start, end);
    return {
      startIndex,
      endIndex,
      startOccId: occIdFor(startIndex),
      endOccId: occIdFor(endIndex),
    };
  }
}

/** 由谱树构建惰性时间线；若演奏位置超过 MAX_EVENTS 会抛出带中文原因的 Error */
export function createTimeline(score: Score): Timeline {
  return new LazyTimeline(score);
}
