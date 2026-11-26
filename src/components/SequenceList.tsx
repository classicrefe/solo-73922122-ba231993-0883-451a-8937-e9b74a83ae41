import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoopRange } from '../score/types';
import type { Timeline } from '../score/timeline';
import { layerShort } from '../score/labels';

/** 顺序栏任何时刻最多挂载的行数（长谱也不会渲染上百万 DOM 节点） */
export const SEQ_WINDOW_SIZE = 100;
/** 当前行距窗口边缘少于该值时，窗口向当前页方向平移，形成“跟随” */
const FOLLOW_EDGE = 12;

interface SequenceListProps {
  timeline: Timeline;
  currentIndex: number;
  range: LoopRange | null;
  onGoto: (index: number) => void;
}

const clampStart = (start: number, total: number): number =>
  Math.max(0, Math.min(start, Math.max(0, total - SEQ_WINDOW_SIZE)));

export function SequenceList({ timeline, currentIndex, range, onGoto }: SequenceListProps) {
  const total = timeline.total;
  const [viewStart, setViewStart] = useState(0);
  const [jumpText, setJumpText] = useState('1');
  const [jumpError, setJumpError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement | null>(null);

  // 换谱（timeline 身份变化）后窗口回到开头
  useEffect(() => {
    setViewStart(0);
  }, [timeline]);

  // 顺序栏窗口跟随当前页：
  // - 当前行完全不在窗口内（如远距离跳页）=> 以当前行为中心重开窗口；
  // - 当前行进入边缘安全带 => 最小幅度平移窗口。
  useEffect(() => {
    setViewStart((prev) => {
      const start = clampStart(prev, total);
      const end = Math.min(total, start + SEQ_WINDOW_SIZE);
      if (currentIndex < start || currentIndex >= end) {
        return clampStart(currentIndex - Math.floor(SEQ_WINDOW_SIZE / 2) + 1, total);
      }
      if (currentIndex < start + FOLLOW_EDGE) {
        return clampStart(currentIndex - FOLLOW_EDGE, total);
      }
      if (currentIndex > end - 1 - FOLLOW_EDGE) {
        return clampStart(currentIndex - SEQ_WINDOW_SIZE + FOLLOW_EDGE + 1, total);
      }
      return start;
    });
  }, [currentIndex, total]);

  // 跳页输入框始终镜像当前演奏序号（输入期间 currentIndex 不变，不会打断打字）
  useEffect(() => {
    setJumpText(String(currentIndex + 1));
    setJumpError(null);
  }, [currentIndex]);

  const start = clampStart(viewStart, total);
  const end = Math.min(total, start + SEQ_WINDOW_SIZE);
  const currentOutsideWindow = currentIndex < start || currentIndex >= end;

  // 只在窗口内按需构造 PerfEvent：最多 100 个
  const rows = useMemo(() => {
    const out = [];
    for (let i = start; i < end; i += 1) out.push(timeline.getEvent(i));
    return out;
  }, [timeline, start, end]);

  // 当前行挂载后，只在列表面板内部滚动到可见，避免 scrollIntoView 连带滚动整个窗口。
  // 统一使用瞬时定位：远跳 / 回绕会让整个 100 行窗口重开，平滑动画可能与连续翻页竞争；
  // 距离接近一屏时直接把当前行居中，否则做最小距离的边缘归位。
  useEffect(() => {
    const el = currentRef.current;
    const container = listRef.current;
    if (!el || !container) return;
    const elRect = el.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    const pad = 10;
    const aboveDelta = elRect.top - cRect.top - pad;
    const belowDelta = elRect.bottom - cRect.bottom + pad;
    const isAbove = aboveDelta < 0;
    const isBelow = belowDelta > 0;
    if (!isAbove && !isBelow) return;

    const centerDelta = elRect.top - cRect.top - cRect.height / 2 + elRect.height / 2;
    if (Math.abs(centerDelta) > cRect.height * 0.8) {
      container.scrollBy?.({ top: centerDelta, behavior: 'auto' });
    } else if (isAbove) {
      container.scrollBy?.({ top: aboveDelta, behavior: 'auto' });
    } else {
      container.scrollBy?.({ top: belowDelta, behavior: 'auto' });
    }
  }, [currentIndex, start, end]);

  const submitJump = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = jumpText.trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 1 || n > total) {
      setJumpError(`演奏序号需是 1–${total.toLocaleString('en-US')} 之间的整数。`);
      return;
    }
    setJumpError(null);
    onGoto(n - 1);
  };

  const shiftWindow = (delta: number) => setViewStart((s) => clampStart(s + delta, total));

  return (
    <aside className="sequence-card">
      <header className="sequence-header">
        <h3>演奏顺序（共 {total.toLocaleString('en-US')} 个位置）</h3>

        <form className="jump-form" data-testid="jump-form" noValidate onSubmit={submitJump}>
          <label htmlFor="jump-input" className="jump-label">
            演奏序号跳页
          </label>
          <div className="jump-controls">
            <input
              id="jump-input"
              data-testid="jump-input"
              className="jump-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={total}
              step={1}
              value={jumpText}
              aria-label="输入演奏序号直接跳页"
              title={`输入 1–${total} 的演奏序号后回车或点“跳页”`}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                setJumpText(e.target.value);
                if (jumpError) setJumpError(null);
              }}
            />
            <span className="jump-total" aria-hidden="true">
              / {total.toLocaleString('en-US')}
            </span>
            <button type="submit" className="btn primary jump-btn" data-testid="jump-apply">
              跳页
            </button>
          </div>
          {jumpError ? (
            <p className="jump-error" data-testid="jump-error" role="alert">
              {jumpError}
            </p>
          ) : null}
        </form>

        <div className="seq-window-bar">
          <button
            type="button"
            className="window-step"
            data-testid="seq-window-prev"
            onClick={() => shiftWindow(-SEQ_WINDOW_SIZE)}
            disabled={start === 0}
            title="向前翻 100 行顺序栏"
          >
            ‹ 上一段
          </button>
          <span className="seq-window-label" data-testid="seq-window-label">
            {start + 1}–{end} 行
          </span>
          <button
            type="button"
            className="window-step"
            data-testid="seq-window-next"
            onClick={() => shiftWindow(SEQ_WINDOW_SIZE)}
            disabled={end >= total}
            title="向后翻 100 行顺序栏"
          >
            下一段 ›
          </button>
        </div>

        {currentOutsideWindow ? (
          <button
            type="button"
            className="seq-follow-current"
            data-testid="seq-follow-current"
            onClick={() =>
              setViewStart(clampStart(currentIndex - Math.floor(SEQ_WINDOW_SIZE / 2) + 1, total))
            }
          >
            ⊙ 定位到当前页（第 {currentIndex + 1} 个位置）
          </button>
        ) : null}

        <p className="seq-header-tip">
          窗口最多渲染 {SEQ_WINDOW_SIZE} 行并跟随当前页；每行是一次实际演奏到的小节，点击直接跳转。
        </p>
      </header>

      <div
        className="sequence-list"
        ref={listRef}
        data-testid="sequence-list"
        data-window-start={start}
        data-window-end={end - 1}
        role="listbox"
        aria-label="演奏顺序"
      >
        {rows.map((ev) => {
          const isCurrent = ev.index === currentIndex;
          const isStart = range?.startIndex === ev.index;
          const isEnd = range?.endIndex === ev.index;
          const insideLoop =
            range !== null && ev.index >= range.startIndex && ev.index <= range.endIndex;
          return (
            <button
              type="button"
              key={ev.occId}
              ref={isCurrent ? currentRef : null}
              role="option"
              aria-selected={isCurrent}
              data-testid="seq-row"
              data-index={ev.index}
              data-current={isCurrent ? 'true' : 'false'}
              onClick={() => onGoto(ev.index)}
              className={[
                'seq-row',
                isCurrent ? 'current' : '',
                insideLoop ? 'in-loop' : '',
                isStart ? 'loop-start' : '',
                isEnd ? 'loop-end' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span className="seq-index">{ev.index + 1}</span>
              <span className="seq-body">
                <span className="seq-line1">
                  <strong>第{ev.measureNo}小节</strong>
                  <span className="seq-notes">{ev.notes.join(' / ')}</span>
                </span>
                {ev.path.length > 0 ? (
                  <span className="seq-badges">
                    {ev.path.map((layer, i) => (
                      <span key={i} className="seq-badge-wrap">
                        <span className="seq-badge">{layerShort(layer)}</span>
                        {layer.endingLabel ? (
                          <span className="seq-badge ending">{layer.endingLabel}</span>
                        ) : null}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="seq-badges">
                    <span className="seq-badge plain">主体</span>
                  </span>
                )}
              </span>
              <span className="seq-flags">
                {isStart ? <span className="flag flag-start">首</span> : null}
                {isEnd ? <span className="flag flag-end">尾</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
