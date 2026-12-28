import { useEffect, useState } from 'react';
import type {
  GroupingSummary,
  TabGroupVisibilityResult,
} from '@/utils/tabGrouping';
import {
  TAB_GROUPING_ACTION_MESSAGE,
  type TabGroupingActionName,
  type TabGroupingActionResultMap,
} from '@/utils/tabGroupingMessages';
import type { FreezeResult, FreezingState, UsageItem } from '@/utils/tabFreezing';
import './App.css';

type SummaryState =
  | {
      kind: 'tidy' | 'undo' | 'ungroup';
      summary: GroupingSummary;
    }
  | {
      kind: 'collapseAll' | 'expandAll';
      summary: TabGroupVisibilityResult;
    };

function App() {
  const [error, setError] = useState<string | null>(null);
  const [isCollapsingGroups, setIsCollapsingGroups] = useState(false);
  const [isExpandingGroups, setIsExpandingGroups] = useState(false);
  const [isUngrouping, setIsUngrouping] = useState(false);
  const [isTidying, setIsTidying] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [summaryState, setSummaryState] = useState<SummaryState | null>(null);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [freezingState, setFreezingState] = useState<FreezingState | null>(null);
  const [freezeResultText, setFreezeResultText] = useState<string | null>(null);
  const [isFreezing, setIsFreezing] = useState(false);

  useEffect(() => {
    void runTabGroupingAction('getLastGroupingOperation')
      .then((operation) => {
        setUndoAvailable(Boolean(operation));
      })
      .catch((caughtError) => {
        setError(getErrorMessage(caughtError));
      });
    void refreshFreezingState()
      .then(setFreezingState)
      .catch((caughtError) => {
        setError(getErrorMessage(caughtError));
      });
  }, []);

  const handleFreezeNow = async () => {
    setError(null);
    setFreezeResultText(null);
    setIsFreezing(true);

    try {
      const result = (await browser.runtime.sendMessage({
        type: 'tabcat:freeze-now',
      })) as FreezeResult;
      setFreezeResultText(
        `检查 ${result.checked} 个页面，冻结 ${result.frozen} 个，跳过 ${result.skipped} 个`,
      );
      setFreezingState(await refreshFreezingState());
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsFreezing(false);
    }
  };

  const handleTidyTabs = async () => {
    setError(null);
    setIsTidying(true);

    try {
      const result = await runTabGroupingAction('groupCurrentWindowTabs');
      setSummaryState({ kind: 'tidy', summary: result.plan.summary });
      setUndoAvailable(result.appliedGroups.length > 0);
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsTidying(false);
    }
  };

  const handleUndo = async () => {
    setError(null);
    setIsUndoing(true);

    try {
      const result = await runTabGroupingAction('undoLastGroupingOperation');
      setSummaryState({
        kind: 'undo',
        summary: {
          eligibleTabCount: result.undoneTabCount,
          groupCount: 0,
          groupedTabCount: 0,
          skippedTabCount: result.skippedTabCount,
        },
      });
      setUndoAvailable(false);
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsUndoing(false);
    }
  };

  const handleCollapseAll = async () => {
    setError(null);
    setIsCollapsingGroups(true);

    try {
      const result = await runTabGroupingAction('collapseAllTabGroups');
      setSummaryState({ kind: 'collapseAll', summary: result });
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsCollapsingGroups(false);
    }
  };

  const handleExpandAll = async () => {
    setError(null);
    setIsExpandingGroups(true);

    try {
      const result = await runTabGroupingAction('expandAllTabGroups');
      setSummaryState({ kind: 'expandAll', summary: result });
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsExpandingGroups(false);
    }
  };

  const handleUngroupAll = async () => {
    setError(null);
    setIsUngrouping(true);

    try {
      const result = await runTabGroupingAction('ungroupAllTabs');
      setSummaryState({
        kind: 'ungroup',
        summary: {
          eligibleTabCount: result.ungroupedTabCount,
          groupCount: result.groupCount,
          groupedTabCount: 0,
          skippedTabCount: result.skippedTabCount,
        },
      });
      setUndoAvailable(false);
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setIsUngrouping(false);
    }
  };

  const isBusy =
    isTidying ||
    isUndoing ||
    isUngrouping ||
    isCollapsingGroups ||
    isExpandingGroups ||
    isFreezing;

  return (
    <main className="popup-shell">
      <section className="heading">
        <p className="eyebrow">TabCat</p>
        <h1>标签页管理</h1>
      </section>

      <section className="popup-panel">
        <div className="panel-heading">
          <div>
            <h2>标签页整理</h2>
            <p>按网站归组，快速收起或恢复分组。</p>
          </div>
        </div>
        <div className="actions">
          <button className="primary-action" disabled={isBusy} onClick={handleTidyTabs} type="button">
            {isTidying ? '整理中…' : '按网站分组'}
          </button>
          <button className="secondary-action" disabled={isBusy} onClick={handleCollapseAll} type="button">
            {isCollapsingGroups ? '收起中…' : '折叠全部'}
          </button>
          <button className="secondary-action" disabled={isBusy} onClick={handleExpandAll} type="button">
            {isExpandingGroups ? '展开中…' : '展开全部'}
          </button>
          <button className="secondary-action" disabled={!undoAvailable || isBusy} onClick={handleUndo} type="button">
            {isUndoing ? '撤销中…' : '撤销上次操作'}
          </button>
          <button className="secondary-action" disabled={isBusy} onClick={handleUngroupAll} type="button">
            {isUngrouping ? '取消中…' : '取消所有分组'}
          </button>
        </div>
      </section>

      <section className="freezing-panel">
        <div className="panel-heading">
          <div>
            <h2>自动冻结</h2>
            <p>
              {freezingState?.settings.enabled
                ? `闲置 ${freezingState.settings.idleMinutes} 分钟后释放后台页面`
                : '当前已暂停'}
            </p>
          </div>
          <span className="freezing-count">
            {freezingState?.discardedCount ?? 0} 个已冻结
          </span>
        </div>
        <button
          className="secondary-action full-width"
          disabled={isBusy}
          onClick={handleFreezeNow}
          type="button"
        >
          {isFreezing ? '检查中...' : '立即冻结符合条件的页面'}
        </button>
        {freezeResultText && <p className="freeze-result">{freezeResultText}</p>}
      </section>

      <UsagePanel items={freezingState?.todayUsage ?? []} />
      {summaryState && <SummaryPanel summaryState={summaryState} />}
      {error && <p className="error-message">{error}</p>}
      <button
        className="options-action"
        onClick={() => {
          void browser.runtime.openOptionsPage();
        }}
        type="button"
      >
        设置与新手向导
      </button>
    </main>
  );
}

async function refreshFreezingState(): Promise<FreezingState> {
  return (await browser.runtime.sendMessage({
    type: 'tabcat:get-freezing-state',
  })) as FreezingState;
}

function SummaryPanel({ summaryState }: { summaryState: SummaryState }) {
  const items = getSummaryItems(summaryState);

  return (
    <section className="summary-panel" aria-live="polite">
      {items.map((item) => (
        <div key={item.label}>
          <span className="summary-number">{item.value}</span>
          <span className="summary-label">{item.label}</span>
        </div>
      ))}
    </section>
  );
}

function UsagePanel({ items }: { items: UsageItem[] }) {
  const total = items.reduce((sum, item) => sum + item.milliseconds, 0);

  return (
    <section className="usage-panel">
      <div className="panel-heading">
        <div>
          <h2>今日网页浏览时长</h2>
          <p>只统计当前浏览器中有焦点的网页。</p>
        </div>
        <strong className="usage-total">{formatDuration(total)}</strong>
      </div>
      {items.length ? (
        <div className="usage-list">
          {items.slice(0, 5).map((item) => (
            <div className="usage-row" key={item.host}>
              <span>{item.host}</span>
              <strong>{formatDuration(item.milliseconds)}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-usage">今天还没有可记录的网页浏览时长。</p>
      )}
    </section>
  );
}

function formatDuration(milliseconds: number): string {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  if (minutes < 1) return '不到 1 分钟';
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (!hours) return `${minutes} 分钟`;
  return remainingMinutes ? `${hours} 小时 ${remainingMinutes} 分钟` : `${hours} 小时`;
}

function getSummaryItems(
  summaryState: SummaryState,
): Array<{ label: string; value: number }> {
  if (summaryState.kind === 'collapseAll') {
    return [
      { label: '分组', value: summaryState.summary.groupCount },
      { label: '已折叠', value: summaryState.summary.collapsedGroupCount },
      {
        label: '原本已收起',
        value: summaryState.summary.unchangedGroupCount,
      },
    ];
  }

  if (summaryState.kind === 'expandAll') {
    return [
      { label: '分组', value: summaryState.summary.groupCount },
      { label: '已展开', value: summaryState.summary.expandedGroupCount },
      { label: '原本已展开', value: summaryState.summary.unchangedGroupCount },
    ];
  }

  if (
    summaryState.kind === 'tidy' ||
    summaryState.kind === 'undo' ||
    summaryState.kind === 'ungroup'
  ) {
    const { kind, summary } = summaryState;
    const middleValue =
      kind === 'tidy' ? summary.groupedTabCount : summary.eligibleTabCount;
    const middleLabel =
      kind === 'tidy'
        ? '个页面已分组'
        : kind === 'undo'
          ? '个页面已撤销'
          : '个页面已取消分组';

    return [
      { label: '分组', value: summary.groupCount },
      { label: middleLabel, value: middleValue },
      { label: '已跳过', value: summary.skippedTabCount },
    ];
  }

  return [];
}

async function runTabGroupingAction<TAction extends TabGroupingActionName>(
  action: TAction,
): Promise<TabGroupingActionResultMap[TAction]> {
  return browser.runtime.sendMessage({
    action,
    type: TAB_GROUPING_ACTION_MESSAGE,
  }) as Promise<TabGroupingActionResultMap[TAction]>;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return '操作失败，请稍后重试。';
}

export default App;
