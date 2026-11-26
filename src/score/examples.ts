import type { Score } from './types';

/** 嵌套反复 + 内外两层尾句的示例，便于一眼验证所有规则 */
export const nestedExample: Score = {
  title: '嵌套反复示例曲',
  composer: '翻谱器自检用',
  body: [
    { no: 1, notes: '1 2 3 1' },
    {
      type: 'repeat',
      label: 'A 段（外层）',
      times: 2,
      body: [
        { no: 2, notes: '3 4 5 -' },
        {
          type: 'repeat',
          label: 'B 句（内层）',
          times: 2,
          body: [{ no: 3, notes: '5 6 5 4 3 1' }],
          endings: [
            { passes: [1], label: '第一尾句', body: [{ no: 4, notes: '2 3 2 -' }] },
            { passes: [2], label: '第二尾句', body: [{ no: 5, notes: '2 5 1 -' }] },
          ],
        },
        { no: 6, notes: '4 3 2 -' },
      ],
      endings: [
        { passes: [1], label: '外层一', body: [{ no: 7, notes: '1 3 5 -' }] },
        { passes: [2], label: '外层二', body: [{ no: 8, notes: '5 4 3 2 1 - - -' }] },
      ],
    },
    { no: 9, notes: '1 - - -' },
  ],
} as unknown as Score;

/** 最简单的普通反复 + 一房 / 二房（小星星片段） */
export const twinkleExample: Score = {
  title: '小星星（反复与一房二房示例）',
  body: [
    { no: 1, notes: '1 1 5 5 | 6 6 5 -' },
    { no: 2, notes: '4 4 3 3 | 2 2 1 -' },
    {
      type: 'repeat',
      label: '副歌',
      times: 2,
      body: [
        { no: 3, notes: '5 5 4 4 | 3 3 2 -' },
        { no: 4, notes: '5 5 4 4 | 3 3 2 -' },
      ],
      endings: [
        { passes: [1], label: '一房', body: [{ no: 5, notes: '2 2 1 -' }] },
        { passes: [2], label: '二房', body: [{ no: 6, notes: '2 2 1 - | 结束句' }] },
      ],
    },
    { no: 7, notes: '1 1 5 5 | 6 6 5 -' },
  ],
} as unknown as Score;

export interface ExampleDef {
  id: string;
  name: string;
  description: string;
  json: string;
}

/**
 * 近百万演奏位置的紧凑长谱：4 层 ×20 遍反复 + 6 小节主体，
 * 20^4 × 6 = 960,000 …… 实际为 20×20×20×(20×6 + 1 + 3) = 992,000，
 * 外加首尾两小节 = 992,002 个演奏位置；JSON 本身很小，用来验证惰性定位 / 远程跳页 / 虚拟窗口。
 * 最内层第 1 遍尾句 1 小节、第 20 遍尾句 3 小节，刻意制造“各遍尾句长短不同”。
 */
const longMarchExample = {
  title: '万里长征练习曲（99 万+ 位置 · 远程跳转 / 循环回绕自检）',
  composer: '翻谱器自检用长谱',
  body: [
    { no: 1, notes: '1 - - - | 长谱开始，直接在右侧输入演奏序号（如 500000）跳页' },
    {
      type: 'repeat',
      label: '远景段',
      times: 20,
      body: [
        {
          type: 'repeat',
          label: '中景句',
          times: 20,
          body: [
            {
              type: 'repeat',
              label: '近景组',
              times: 20,
              body: [
                {
                  type: 'repeat',
                  label: '颗粒型（尾句长短不一）',
                  times: 20,
                  body: [
                    { no: 101, notes: '1 2 3 5 | 5 3 2 1' },
                    { no: 102, notes: '5 6 5 3 | 1 3 5 -' },
                    { no: 103, notes: '3 5 6 i | 6 5 3 -' },
                    { no: 104, notes: '2 3 5 6 | 5 3 2 -' },
                    { no: 105, notes: '4 5 6 i | i 6 5 -' },
                    { no: 106, notes: '5 4 3 2 | 1 - - -' },
                  ],
                  endings: [
                    {
                      passes: [1],
                      label: '短尾句（仅 1 小节）',
                      body: [{ no: 111, notes: '2 - - - | 第一遍短尾句' }],
                    },
                    {
                      passes: [20],
                      label: '长尾句（3 小节）',
                      body: [
                        { no: 121, notes: 'i - 7 6 | 5 - - -' },
                        { no: 122, notes: '5 - 4 3 | 2 - - -' },
                        { no: 123, notes: '1 - - - | 第二十遍三小节长尾句' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    { no: 999, notes: '1 - - - | 全曲结束' },
  ],
};

export const examples: ExampleDef[] = [
  {
    id: 'nested',
    name: '嵌套反复示例',
    description: '外层反复 2 遍，主体内含内层反复与两层尾句',
    json: JSON.stringify(nestedExample, null, 2),
  },
  {
    id: 'twinkle',
    name: '小星星 · 一房二房',
    description: '普通反复段 + 第一 / 第二尾句',
    json: JSON.stringify(twinkleExample, null, 2),
  },
  {
    id: 'longmarch',
    name: '万里长征 · 99 万位置长谱',
    description: '4 层 ×20 遍反复，共 992,002 个演奏位置；用于远程跳页与循环回绕演示',
    json: JSON.stringify(longMarchExample, null, 2),
  },
];

export const defaultExample = examples[0];
