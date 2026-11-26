import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { examples } from './score/examples';

const longJson = examples.find((e) => e.id === 'longmarch')!.json;

function positionText(): string {
  return (screen.getByTestId('position-label').textContent ?? '').replace(/,/g, '');
}

async function loadLongScore() {
  render(<App />);
  const select = screen.getByTestId('example-select') as HTMLSelectElement;
  fireEvent.change(select, { target: { value: 'longmarch' } });
}

function jumpTo(value: string) {
  const input = screen.getByTestId('jump-input') as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(screen.getByTestId('jump-form'));
}

describe('百万级长谱：虚拟窗口 + 序号跳页', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('载入 992,002 位置长谱：顺序栏只渲染 100 行，窗口从 1 开始', () => {
    loadLongScore();
    expect(screen.getByTestId('score-title').textContent).toContain('万里长征');
    expect(positionText()).toMatch(/1\s*\/\s*992,?002/);
    expect(screen.getAllByTestId('seq-row')).toHaveLength(100);
    expect(screen.getByTestId('sequence-list').getAttribute('data-window-start')).toBe('0');
    expect(screen.getByTestId('seq-window-label').textContent).toContain('1–100');
  });

  it('输入 500001 直接远跳：当前页 / 窗口 / aria-selected 都落到第 500001 个位置', () => {
    loadLongScore();
    jumpTo('500001');

    expect(positionText()).toMatch(/500001\s*\/\s*992,?002/);
    // 远跳后以当前行为中心重开 100 行窗口：start = 500000 - 50 + 1 = 499951
    const list = screen.getByTestId('sequence-list');
    expect(list.getAttribute('data-window-start')).toBe('499951');
    expect(screen.getAllByTestId('seq-row')).toHaveLength(100);

    const current = screen
      .getAllByTestId('seq-row')
      .find((r) => r.getAttribute('data-current') === 'true')!;
    expect(current.getAttribute('data-index')).toBe('500000');
    expect(current.getAttribute('aria-selected')).toBe('true');
  });

  it('非法序号给出原因且不跳页', () => {
    loadLongScore();
    jumpTo('9999999');
    expect(screen.getByTestId('jump-error').textContent).toMatch(/1–992,002/);
    expect(positionText()).toMatch(/1\s*\/\s*992,?002/);

    jumpTo('abc');
    expect(screen.getByTestId('jump-error')).toBeInTheDocument();
    expect(positionText()).toMatch(/1\s*\/\s*992,?002/);
  });

  it('窗口翻段按钮可前后移动渲染窗口', () => {
    loadLongScore();
    fireEvent.click(screen.getByTestId('seq-window-next'));
    expect(screen.getByTestId('sequence-list').getAttribute('data-window-start')).toBe('100');
    expect(screen.getByTestId('seq-window-label').textContent).toContain('101–200');
    expect(screen.getAllByTestId('seq-row')[0].getAttribute('data-index')).toBe('100');

    fireEvent.click(screen.getByTestId('seq-window-prev'));
    expect(screen.getByTestId('sequence-list').getAttribute('data-window-start')).toBe('0');
  });
});

describe('长谱循环：同一小节不同遍 + 端点不在渲染窗口也能双向回绕', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('#2 与 #500001（都是第101小节的不同遍）设为首尾，远距端点不渲染仍可回绕', () => {
    loadLongScore();

    jumpTo('2');
    expect(positionText()).toMatch(/2\s*\/\s*992,?002/);
    fireEvent.click(screen.getByTestId('btn-mark-start'));

    jumpTo('500001');
    expect(positionText()).toMatch(/500001\s*\/\s*992,?002/);
    fireEvent.click(screen.getByTestId('btn-mark-end'));

    const range = screen.getByTestId('loop-range').textContent!.replace(/\s+/g, ' ');
    expect(range).toContain('#2');
    expect(range).toContain('#500001');
    expect(range).toContain('第101小节');

    // 首端点 occ-1 不在当前 100 行窗口（499951..500050）内
    expect(document.querySelector('[data-testid="seq-row"][data-index="1"]')).toBeNull();

    // 尾 -> 下一页：回绕到首 #2（不依赖端点行是否挂载）
    fireEvent.click(screen.getByTestId('btn-next'));
    expect(positionText()).toMatch(/2\s*\/\s*992,?002/);
    expect(screen.getByTestId('loop-laps').textContent).toContain('1');

    // 首 -> 上一页：反向回绕到尾 #500001
    fireEvent.click(screen.getByTestId('btn-prev'));
    expect(positionText()).toMatch(/500001\s*\/\s*992,?002/);
    expect(screen.getByTestId('loop-laps').textContent).toContain('2');
  });
});

describe('刷新恢复 / 续练记录兼容', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('从 localStorage 恢复长谱、远距当前页与循环（旧 v1 记录格式）', () => {
    window.localStorage.setItem(
      'jianpu-turner-state-v1',
      JSON.stringify({
        source: longJson,
        index: 500000,
        marks: { startOccId: 'occ-1', endOccId: 'occ-500000' },
      }),
    );
    render(<App />);

    expect(screen.getByTestId('score-title').textContent).toContain('万里长征');
    expect(positionText()).toMatch(/500001\s*\/\s*992,?002/);
    const range = screen.getByTestId('loop-range').textContent!.replace(/\s+/g, ' ');
    expect(range).toContain('#2');
    expect(range).toContain('#500001');

    // 恢复后直接翻页：尾 -> 首回绕仍然成立
    fireEvent.click(screen.getByTestId('btn-next'));
    expect(positionText()).toMatch(/2\s*\/\s*992,?002/);
  });

  it('旧的短谱续练记录（occ-N 标记）照常可用', () => {
    const nested = examples[0].json;
    window.localStorage.setItem(
      'jianpu-turner-state-v1',
      JSON.stringify({
        source: nested,
        index: 4,
        marks: { startOccId: 'occ-2', endOccId: 'occ-4' },
      }),
    );
    render(<App />);
    expect(positionText()).toMatch(/5\s*\/\s*16/);
    expect(screen.getByTestId('loop-range').textContent).toContain('#3');
    fireEvent.click(screen.getByTestId('btn-next'));
    expect(positionText()).toMatch(/3\s*\/\s*16/);
  });
});

describe('超限新谱：提示原因并保留原谱 / 当前页 / 循环', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('提交 5 层 ×20 反复（320 万位置）时报 100 万上限，背后状态不变', () => {
    render(<App />);

    // 建立 #1..#3 循环并停在 #3
    fireEvent.click(screen.getAllByTestId('seq-row')[0]);
    fireEvent.click(screen.getByTestId('btn-mark-start'));
    fireEvent.click(screen.getAllByTestId('seq-row')[2]);
    fireEvent.click(screen.getByTestId('btn-mark-end'));
    expect(positionText()).toMatch(/3\s*\/\s*16/);

    fireEvent.click(screen.getByTestId('btn-open-json'));
    const editor = screen.getByTestId('json-editor') as HTMLTextAreaElement;
    let over: unknown = { no: 1, notes: '1' };
    for (let d = 0; d < 5; d += 1) over = { type: 'repeat', times: 20, body: [over] };
    fireEvent.change(editor, {
      target: { value: JSON.stringify({ title: '超限谱', body: [over] }) },
    });
    fireEvent.click(screen.getByTestId('json-apply'));

    const error = screen.getByTestId('json-error');
    expect(error.textContent).toMatch(/100 万/);
    // 对话框仍在，原谱 / 位置 / 循环原样保留
    expect(screen.getByTestId('json-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('score-title').textContent).toContain('嵌套反复示例曲');
    expect(positionText()).toMatch(/3\s*\/\s*16/);
    const range = screen.getByTestId('loop-range').textContent!.replace(/\s+/g, ' ');
    expect(range).toContain('#1');
    expect(range).toContain('#3');
  });
});
