import { describe, expect, it } from 'vitest';
import { expandScore } from './expand';
import { parseScoreText, MAX_EVENTS } from './parse';
import { createTimeline, occIdFor, parseOccId } from './timeline';
import { examples } from './examples';
import type { PerfEvent, Score, ScoreNode } from './types';

/** 独立的朴素逐个枚举参考实现（模拟旧 expand 逻辑），作为随机定位的对照预言机 */
function bruteExpand(score: Score): PerfEvent[] {
  const out: PerfEvent[] = [];
  const walk = (nodes: ScoreNode[], path: PerfEvent['path']) => {
    for (const node of nodes) {
      if (node.kind === 'measure') {
        out.push({
          occId: `occ-${out.length}`,
          index: out.length,
          nodeId: node.id,
          measureNo: node.no,
          autoNo: node.autoNo,
          notes: node.notes,
          path: path.map((p) => ({ ...p })),
        });
      } else {
        for (let pass = 1; pass <= node.times; pass += 1) {
          const base = { repeatId: node.id, label: node.label, pass, times: node.times };
          walk(node.body, [...path, { ...base, endingLabel: null }]);
          const ending = node.endings.find((e) => e.passes.includes(pass));
          if (ending) walk(ending.body, [...path, { ...base, endingLabel: ending.label }]);
        }
      }
    }
  };
  walk(score.body, []);
  return out;
}

/** 确定性伪随机，保证测试可复现 */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 随机生成带嵌套反复、各遍不等长尾句的谱树（规模很小） */
function randomScore(seed: number): Score {
  const rand = mulberry32(seed);
  let measureSeq = 0;
  const makeMeasure = (): ScoreNode =>
    ({
      kind: 'measure',
      id: `m-${measureSeq}`,
      no: ++measureSeq,
      autoNo: measureSeq,
      notes: ['1 2 3'],
    }) as ScoreNode;

  const makeNodes = (depth: number): ScoreNode[] => {
    const count = 1 + Math.floor(rand() * 3);
    const nodes: ScoreNode[] = [];
    for (let i = 0; i < count; i += 1) {
      if (depth < 3 && rand() < 0.45) {
        const times = 2 + Math.floor(rand() * 3); // 2..4
        const endingCount = Math.floor(rand() * times); // 0..times-1 条
        const usedPasses = new Set<number>();
        const endings = [];
        for (let e = 0; e < endingCount; e += 1) {
          let pass = 1 + Math.floor(rand() * times);
          while (usedPasses.has(pass)) pass = 1 + (pass % times);
          usedPasses.add(pass);
          // 关键：每条尾句长度随机 1..4，各遍尾句长短不一
          const len = 1 + Math.floor(rand() * 4);
          endings.push({
            id: `e-${seed}-${depth}-${e}`,
            passes: [pass],
            label: `尾句${pass}`,
            body: Array.from({ length: len }, makeMeasure),
          });
        }
        nodes.push({
          kind: 'repeat',
          id: `r-${seed}-${depth}-${i}`,
          label: `R${depth}-${i}`,
          times,
          body: makeNodes(depth + 1),
          endings,
        } as ScoreNode);
      } else {
        nodes.push(makeMeasure());
      }
    }
    return nodes;
  };

  return { title: '随机谱', body: makeNodes(0) };
}

describe('Timeline 惰性随机访问与全量展开一致', () => {
  it.each(examples.filter((ex) => ex.id !== 'longmarch').map((ex) => [ex.id, ex.json] as const))(
    '示例 %s：每个下标事件都与朴素枚举完全一致',
    (_id, json) => {
      const score = parseScoreText(json);
      const eager = bruteExpand(score);
      const tl = createTimeline(score);
      expect(tl.total).toBe(eager.length);
      for (let i = 0; i < tl.total; i += 1) {
        const a = tl.getEvent(i);
        const b = eager[i];
        expect(a).toEqual(b);
        expect(a.occId).toBe(occIdFor(i));
        expect(a.index).toBe(i);
      }
    },
  );

  it('长谱：在头部 / 尾部 / 大量伪随机下标上与朴素枚举一致（不全量深比，避免测试变慢）', () => {
    const ex = examples.find((e) => e.id === 'longmarch')!;
    const score = parseScoreText(ex.json);
    const eager = bruteExpand(score); // 992,002 个事件，仅测试环境一次性枚举
    const tl = createTimeline(score);
    expect(tl.total).toBe(eager.length);

    const sample = new Set<number>();
    [0, 1, 2, 7, 8, 99, 100, 123456, 500000, 991990, 991998, 991999, 992000, 992001].forEach((i) =>
      sample.add(i),
    );
    const rand = mulberry32(42);
    for (let k = 0; k < 400; k += 1) sample.add(Math.floor(rand() * tl.total));
    for (const i of sample) {
      expect(tl.getEvent(i)).toEqual(eager[i]);
    }
  });

  it('200 棵随机嵌套 + 不等长尾句谱：随机定位结果与逐个枚举一致', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const score = randomScore(seed * 7919);
      const eager = bruteExpand(score);
      const tl = createTimeline(score);
      expect(tl.total).toBe(eager.length);
      // 全量核对（随机谱都很小），确保二分定位 / 尾句长度减法无偏移
      for (let i = 0; i < tl.total; i += 1) {
        expect(tl.getEvent(i)).toEqual(eager[i]);
      }
    }
  });
});

describe('各遍尾句长短不同时的小节与遍次', () => {
  it('3 遍反复：第1遍1小节尾句、第2遍3小节尾句、第3遍无尾句', () => {
    const score = parseScoreText(
      JSON.stringify({
        body: [
          { no: 1, notes: '1' },
          {
            type: 'repeat',
            label: 'R',
            times: 3,
            body: [
              { no: 2, notes: '2' },
              { no: 3, notes: '3' },
            ],
            endings: [
              { passes: [1], label: '短尾', body: [{ no: 4, notes: '4' }] },
              {
                passes: [2],
                label: '长尾',
                body: [
                  { no: 5, notes: '5' },
                  { no: 6, notes: '6' },
                  { no: 7, notes: '7' },
                ],
              },
            ],
          },
          { no: 8, notes: '8' },
        ],
      }),
    );
    const tl = createTimeline(score);
    const nos = Array.from({ length: tl.total }, (_, i) => tl.getEvent(i).measureNo);
    expect(nos).toEqual([1, 2, 3, 4, 2, 3, 5, 6, 7, 2, 3, 8]);
    expect(tl.total).toBe(12);

    // 长尾三小节都挂在“第 2 遍 / 长尾”下
    for (const i of [6, 7, 8]) {
      const layer = tl.getEvent(i).path[0];
      expect(layer.pass).toBe(2);
      expect(layer.endingLabel).toBe('长尾');
    }
    // 短尾在第 1 遍
    const shortEnding = tl.getEvent(3).path[0];
    expect(shortEnding.pass).toBe(1);
    expect(shortEnding.endingLabel).toBe('短尾');
    // 第 3 遍主体无尾句
    for (const i of [9, 10]) {
      const layer = tl.getEvent(i).path[0];
      expect(layer.pass).toBe(3);
      expect(layer.endingLabel).toBeNull();
    }
  });
});

describe('长谱与 100 万上限', () => {
  it('内置万里长征示例为 992,002 个位置，且远距离下标可直接定位', () => {
    const ex = examples.find((e) => e.id === 'longmarch')!;
    const tl = createTimeline(parseScoreText(ex.json));
    expect(tl.total).toBe(992_002);
    expect(tl.getEvent(1).measureNo).toBe(101);
    const far = tl.getEvent(500_000);
    expect(far.measureNo).toBe(101);
    expect(far.path.map((p) => p.pass)).toEqual([11, 2, 13, 6]);
    // 最末尾句长短不一：992000/992001 位置（1-based）是第 20 遍 3 小节长尾的后两小节
    expect(tl.getEvent(991_999).measureNo).toBe(122);
    expect(tl.getEvent(992_000).measureNo).toBe(123);
    expect(tl.getEvent(992_000).path[3].endingLabel).toContain('长尾句');
    expect(tl.getEvent(992_001).measureNo).toBe(999);
  });

  it('MAX_EVENTS 为 100 万', () => {
    expect(MAX_EVENTS).toBe(1_000_000);
  });

  it('紧凑的 5 层 ×20 反复（320 万位置）被拒绝并说明 100 万上限', () => {
    let body: unknown = { no: 1, notes: '1' };
    for (let d = 0; d < 5; d += 1) {
      body = { type: 'repeat', times: 20, body: [body] };
    }
    const score = parseScoreText(JSON.stringify({ body: [body] }));
    expect(() => createTimeline(score)).toThrow(/100 万/);
    expect(() => expandScore(score)).toThrow(/1,000,000/);
  });
});

describe('occId 下标解析与循环区间（不依赖事件枚举 / 渲染窗口）', () => {
  it('parseOccId 只接受范围内的 occ-N', () => {
    expect(parseOccId('occ-0', 16)).toBe(0);
    expect(parseOccId('occ-15', 16)).toBe(15);
    expect(parseOccId('occ-16', 16)).toBeNull();
    expect(parseOccId('occ--1', 16)).toBeNull();
    expect(parseOccId('occ-abc', 16)).toBeNull();
    expect(parseOccId(null, 16)).toBeNull();
  });

  it('长谱中两个远距离 occId（同一小节不同遍）可直接解析并归一化', () => {
    const ex = examples.find((e) => e.id === 'longmarch')!;
    const tl = createTimeline(parseScoreText(ex.json));
    const range = tl.resolveRange({ startOccId: 'occ-500000', endOccId: 'occ-1' });
    expect(range).not.toBeNull();
    expect(range).toMatchObject({ startIndex: 1, endIndex: 500_000 });
    expect(range!.startOccId).toBe('occ-1');
    expect(range!.endOccId).toBe('occ-500000');
    // 即使端点行不在顺序栏的 100 行窗口内，occId 依然有效
    expect(tl.hasOccId('occ-1')).toBe(true);
    expect(tl.hasOccId('occ-500000')).toBe(true);
    expect(tl.hasOccId('occ-992002')).toBe(false);
    expect(tl.resolveRange({ startOccId: 'occ-1', endOccId: null })).toBeNull();
  });
});
