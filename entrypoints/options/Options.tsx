import { useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type DomainRule,
  type FreezeMode,
  type FreezingScope,
  getSettings,
  ignoredDomainsToInput,
  normalizeDomainInput,
  normalizeSettings,
  parseIgnoredDomainsInput,
  resetSettings,
  saveSettings,
  type GroupingMode,
  type GroupingScope,
  type RuleAction,
  type RuleMatchMode,
  type TabCatSettings,
} from '@/utils/settings';
import type { FreezingState, UsageItem } from '@/utils/tabFreezing';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type RuleDraft = Omit<DomainRule, 'enabled' | 'id'>;
type WizardStep = 1 | 2 | 3;

const DEFAULT_RULE_DRAFT: RuleDraft = {
  action: 'name',
  matchMode: 'exact',
  pattern: '',
  value: '',
};

function Options() {
  const [error, setError] = useState<string | null>(null);
  const [ignoredDomainsInput, setIgnoredDomainsInput] = useState('');
  const [ruleDraft, setRuleDraft] = useState<RuleDraft>(DEFAULT_RULE_DRAFT);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [settings, setSettings] = useState<TabCatSettings>(DEFAULT_SETTINGS);
  const [settingsJson, setSettingsJson] = useState('');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [sideTabsConfirmed, setSideTabsConfirmed] = useState(false);
  const [todayUsage, setTodayUsage] = useState<UsageItem[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);

  useEffect(() => {
    const onboardingRequested =
      new URLSearchParams(window.location.search).get('onboarding') === '1';

    void getSettings()
      .then((storedSettings) => {
        setSettings(storedSettings);
        setIgnoredDomainsInput(
          ignoredDomainsToInput(storedSettings.ignoredDomains),
        );
        setShowOnboarding(onboardingRequested || !storedSettings.onboardingCompleted);
      })
      .catch((caughtError) => {
        setError(getErrorMessage(caughtError));
      });

    void refreshUsage().catch((caughtError) => {
      setError(getErrorMessage(caughtError));
    });
  }, []);

  const updateSetting = <TKey extends keyof TabCatSettings>(
    key: TKey,
    value: TabCatSettings[TKey],
  ) => {
    setSettings((currentSettings) => ({
      ...currentSettings,
      [key]: value,
    }));
    setSaveState('idle');
  };

  const updateRule = (id: string, changes: Partial<DomainRule>) => {
    setSettings((currentSettings) => ({
      ...currentSettings,
      domainRules: currentSettings.domainRules.map((rule) =>
        rule.id === id ? { ...rule, ...changes } : rule,
      ),
    }));
    setSaveState('idle');
  };

  const updateFreezingSetting = <TKey extends keyof TabCatSettings['freezing']>(
    key: TKey,
    value: TabCatSettings['freezing'][TKey],
  ) => {
    updateSetting('freezing', {
      ...settings.freezing,
      [key]: value,
    });
  };

  const removeRule = (id: string) => {
    setSettings((currentSettings) => ({
      ...currentSettings,
      domainRules: currentSettings.domainRules.filter((rule) => rule.id !== id),
    }));
    setSaveState('idle');
  };

  const handleAddRule = () => {
    const pattern = normalizeDomainInput(ruleDraft.pattern);

    if (!pattern) {
      setError('请输入有效的域名。');
      return;
    }

    if (ruleDraft.action !== 'ignore' && !ruleDraft.value.trim()) {
      setError('请输入分组名称。');
      return;
    }

    updateSetting('domainRules', [
      ...settings.domainRules,
      {
        action: ruleDraft.action,
        enabled: true,
        id: createRuleId(),
        matchMode: ruleDraft.matchMode,
        pattern,
        value: ruleDraft.action === 'ignore' ? '' : ruleDraft.value.trim(),
      },
    ]);
    setRuleDraft(DEFAULT_RULE_DRAFT);
    setError(null);
  };

  const handleSave = async () => {
    setError(null);
    setSaveState('saving');

    try {
      const savedSettings = await saveSettings({
        ...settings,
        ignoredDomains: parseIgnoredDomainsInput(ignoredDomainsInput),
      });

      setSettings(savedSettings);
      setIgnoredDomainsInput(ignoredDomainsToInput(savedSettings.ignoredDomains));
      setSaveState('saved');
      await refreshUsage();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
      setSaveState('error');
    }
  };

  const handleReset = async () => {
    setError(null);
    setSaveState('saving');

    try {
      const defaultSettings = await resetSettings();
      setSettings(defaultSettings);
      setIgnoredDomainsInput(ignoredDomainsToInput(defaultSettings.ignoredDomains));
      setSaveState('saved');
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
      setSaveState('error');
    }
  };

  const handleExportSettings = () => {
    const exportSettings = normalizeSettings({
      ...settings,
      ignoredDomains: parseIgnoredDomainsInput(ignoredDomainsInput),
    });

    setSettingsJson(JSON.stringify(exportSettings, null, 2));
    setSaveState('idle');
  };

  const handleImportSettings = async () => {
    setError(null);
    setSaveState('saving');

    try {
      const parsedSettings = JSON.parse(settingsJson) as unknown;
      const savedSettings = await saveSettings(normalizeSettings(parsedSettings));
      setSettings(savedSettings);
      setIgnoredDomainsInput(ignoredDomainsToInput(savedSettings.ignoredDomains));
      setSettingsJson(JSON.stringify(savedSettings, null, 2));
      setSaveState('saved');
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
      setSaveState('error');
    }
  };

  const openOnboarding = () => {
    setError(null);
    setWizardStep(1);
    setSideTabsConfirmed(false);
    setShowOnboarding(true);
  };

  const verifyWizardStep = async () => {
    setError(null);

    if (wizardStep === 1) {
      if (!sideTabsConfirmed) {
        setError('请先完成 Chrome 侧边标签页设置，并勾选确认项。');
        return;
      }

      setWizardStep(2);
      return;
    }

    setWizardBusy(true);

    try {
      if (wizardStep === 2) {
        const savedSettings = await saveSettings({
          autoGroupNewTabs: settings.autoGroupNewTabs,
          groupingMode: settings.groupingMode,
          scope: settings.scope,
          minGroupSize: settings.minGroupSize,
          arrangeTabsAfterGrouping: settings.arrangeTabsAfterGrouping,
          collapseNewGroups: settings.collapseNewGroups,
          includePinnedTabs: settings.includePinnedTabs,
          groupUngroupedTabs: settings.groupUngroupedTabs,
        });

        setSettings(savedSettings);
        const passed =
          savedSettings.autoGroupNewTabs === settings.autoGroupNewTabs &&
          savedSettings.groupingMode === settings.groupingMode &&
          savedSettings.scope === settings.scope &&
          savedSettings.minGroupSize === settings.minGroupSize &&
          savedSettings.arrangeTabsAfterGrouping === settings.arrangeTabsAfterGrouping &&
          savedSettings.collapseNewGroups === settings.collapseNewGroups &&
          savedSettings.includePinnedTabs === settings.includePinnedTabs &&
          savedSettings.groupUngroupedTabs === settings.groupUngroupedTabs;

        if (!passed) {
          setError('自动分组设置没有通过校验，请重试。');
          return;
        }

        setWizardStep(3);
        return;
      }

      const freezingSettings = { ...settings.freezing };
      const savedSettings = await saveSettings({
        freezing: freezingSettings,
        onboardingCompleted: true,
      });

      setSettings(savedSettings);
      const passed =
        savedSettings.onboardingCompleted &&
        savedSettings.freezing.enabled === freezingSettings.enabled &&
        savedSettings.freezing.freezeMode === freezingSettings.freezeMode &&
        savedSettings.freezing.idleMinutes === freezingSettings.idleMinutes &&
        savedSettings.freezing.scope === freezingSettings.scope &&
        savedSettings.freezing.keepPinnedTabs === freezingSettings.keepPinnedTabs &&
        savedSettings.freezing.keepAudibleTabs === freezingSettings.keepAudibleTabs &&
        savedSettings.freezing.keepDirtyForms === freezingSettings.keepDirtyForms &&
        savedSettings.freezing.whitelist === freezingSettings.whitelist;

      if (!passed) {
        setError('自动冻结设置没有通过校验，请重试。');
        return;
      }

      setShowOnboarding(false);
      await refreshUsage();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      setWizardBusy(false);
    }
  };

  const openChromeAppearanceSettings = () => {
    void browser.tabs.create({ url: 'chrome://settings/appearance' });
  };

  return (
    <main className="options-shell">
      <header className="options-topbar">
        <div className="title-block">
          <p className="eyebrow">TabCat</p>
          <h1>标签页管理</h1>
          <p className="page-lead">自动分组、自动冻结，并记录今天的网页浏览时长。</p>
        </div>

        <div className="header-actions">
          <div aria-live="polite" className="status-slot">
            {saveState === 'saved' && <span className="save-state">已保存</span>}
            {error && <span className="error-message">{error}</span>}
          </div>
          <button className="secondary-action" onClick={openOnboarding} type="button">
            查看新手引导
          </button>
          <button
            className="secondary-action"
            disabled={saveState === 'saving'}
            onClick={handleReset}
            type="button"
          >
           恢复默认
          </button>
          <button
            className="primary-action"
            disabled={saveState === 'saving'}
            onClick={() => void handleSave()}
            type="button"
          >
            {saveState === 'saving' ? '保存中…' : '保存设置'}
          </button>
        </div>
      </header>

      <div className="options-grid">
        <section className="settings-panel">
          <PanelHeading title="标签页整理" description="决定新页面如何按网站归类。" />
          <div className="field-stack">
            <label className="toggle-field">
              <input
                checked={settings.autoGroupNewTabs}
                type="checkbox"
                onChange={(event) => updateSetting('autoGroupNewTabs', event.target.checked)}
              />
              <span>自动把新标签页加入网站分组</span>
            </label>
            <label className="field">
              <span>分组依据</span>
              <select
                value={settings.groupingMode}
                onChange={(event) => updateSetting('groupingMode', event.target.value as GroupingMode)}
              >
                <option value="rootDomain">根域名（推荐）</option>
                <option value="hostname">完整主机名</option>
              </select>
              <span className="field-hint">例如 docs.google.com 和 drive.google.com 会归到 google.com。</span>
            </label>
            <label className="field">
              <span>处理范围</span>
              <select
                value={settings.scope}
                onChange={(event) => updateSetting('scope', event.target.value as GroupingScope)}
              >
                <option value="currentWindow">当前窗口</option>
                <option value="allWindows">所有窗口</option>
              </select>
            </label>
            <label className="field">
              <span>同组至少需要几个页面</span>
              <input
                min={2}
                type="number"
                value={settings.minGroupSize}
                onChange={(event) => updateSetting('minGroupSize', Math.max(2, Number(event.target.value)))}
              />
            </label>
            <div className="toggle-stack">
              <label className="toggle-field">
                <input
                  checked={settings.arrangeTabsAfterGrouping}
                  type="checkbox"
                  onChange={(event) => updateSetting('arrangeTabsAfterGrouping', event.target.checked)}
                />
                <span>分组后把同组页面整理到一起</span>
              </label>
              <label className="toggle-field">
                <input
                  checked={settings.collapseNewGroups}
                  type="checkbox"
                  onChange={(event) => updateSetting('collapseNewGroups', event.target.checked)}
                />
                <span>新建分组后自动折叠</span>
              </label>
              <label className="toggle-field">
                <input
                  checked={settings.includePinnedTabs}
                  type="checkbox"
                  onChange={(event) => updateSetting('includePinnedTabs', event.target.checked)}
                />
                <span>允许固定标签页参与分组</span>
              </label>
              <label className="toggle-field">
                <input
                  checked={settings.groupUngroupedTabs}
                  type="checkbox"
                  onChange={(event) => updateSetting('groupUngroupedTabs', event.target.checked)}
                />
                <span>把未分组页面放入“未分组”分组</span>
              </label>
            </div>
          </div>
        </section>

        <section className="settings-panel">
          <PanelHeading title="性能管理" description="自动释放长时间不用的后台页面。" />
          <div className="field-stack">
            <label className="toggle-field">
              <input
                checked={settings.freezing.enabled}
                type="checkbox"
                onChange={(event) => updateFreezingSetting('enabled', event.target.checked)}
              />
              <span>启用自动冻结</span>
            </label>
            <label className="field">
              <span>闲置多久后冻结</span>
              <div className="inline-field">
                <input
                  min={1}
                  max={1440}
                  type="number"
                  value={settings.freezing.idleMinutes}
                  onChange={(event) => updateFreezingSetting('idleMinutes', Math.min(1440, Math.max(1, Number(event.target.value))))}
                />
                <span className="unit-label">分钟</span>
              </div>
            </label>
            <label className="field">
              <span>冻结方式</span>
              <select
                value={settings.freezing.freezeMode}
                onChange={(event) => updateFreezingSetting('freezeMode', event.target.value as FreezeMode)}
              >
                <option value="discard">释放内存，打开时由 Chrome 恢复</option>
                <option value="placeholder">替换成冻结页，手动恢复</option>
              </select>
            </label>
            <label className="field">
              <span>作用范围</span>
              <select
                value={settings.freezing.scope}
                onChange={(event) => updateFreezingSetting('scope', event.target.value as FreezingScope)}
              >
                <option value="allWindows">所有窗口</option>
                <option value="currentWindow">当前窗口</option>
              </select>
            </label>
            <div className="toggle-stack">
              <label className="toggle-field">
                <input checked={settings.freezing.keepPinnedTabs} type="checkbox" onChange={(event) => updateFreezingSetting('keepPinnedTabs', event.target.checked)} />
                <span>保留固定标签页</span>
              </label>
              <label className="toggle-field">
                <input checked={settings.freezing.keepAudibleTabs} type="checkbox" onChange={(event) => updateFreezingSetting('keepAudibleTabs', event.target.checked)} />
                <span>保留正在播放声音的页面</span>
              </label>
              <label className="toggle-field">
                <input checked={settings.freezing.keepDirtyForms} type="checkbox" onChange={(event) => updateFreezingSetting('keepDirtyForms', event.target.checked)} />
                <span>保留有未保存表单改动的页面</span>
              </label>
            </div>
          </div>
        </section>

        <section className="settings-panel usage-panel">
          <PanelHeading title="今日网页浏览时长" description="只统计当前浏览器中有焦点、且 Chrome 未检测到离开电脑的网页。" />
          <UsageList items={todayUsage} loading={usageLoading} />
          <button className="secondary-action full-width" onClick={() => void refreshUsage()} type="button">
            刷新统计
          </button>
        </section>

        <section className="settings-panel">
          <PanelHeading title="例外规则" description="这些页面不会参与对应的自动整理。" />
          <label className="field">
            <span>不参与分组的域名</span>
            <textarea
              aria-describedby="ignored-domains-hint"
              placeholder={'每行一个域名，例如：\ngithub.com\nlocalhost'}
              value={ignoredDomainsInput}
              onChange={(event) => {
                setIgnoredDomainsInput(event.target.value);
                setSaveState('idle');
              }}
            />
            <span className="field-hint" id="ignored-domains-hint">支持每行一个，也支持用逗号分隔；粘贴网址时会自动提取域名。</span>
          </label>
          <label className="field">
            <span>不参与冻结的域名</span>
            <textarea
              placeholder={'每行一个域名，例如：\ngmail.com\nnotion.so'}
              value={settings.freezing.whitelist}
              onChange={(event) => updateFreezingSetting('whitelist', event.target.value)}
            />
            <span className="field-hint">白名单里的页面永远不会被自动冻结。</span>
          </label>
        </section>

        <section className="settings-panel panel-wide rules-section">
          <PanelHeading title="高级域名规则" description="规则按从上到下的顺序执行，可自定义分组名称、合并方式或直接忽略网站。" />
          <div className="rules-list">
            <div className="rule-row rule-header">
              <span>启用</span>
              <span>域名</span>
              <span>匹配方式</span>
              <span>动作</span>
              <span>分组名称</span>
              <span />
            </div>
            {settings.domainRules.map((rule) => (
              <div className="rule-row" key={rule.id}>
                <input checked={rule.enabled} type="checkbox" onChange={(event) => updateRule(rule.id, { enabled: event.target.checked })} />
                <input value={rule.pattern} onChange={(event) => updateRule(rule.id, { pattern: event.target.value })} />
                <select value={rule.matchMode} onChange={(event) => updateRule(rule.id, { matchMode: event.target.value as RuleMatchMode })}>
                  <option value="exact">完全匹配</option>
                  <option value="rootDomain">根域名</option>
                  <option value="suffix">域名后缀</option>
                </select>
                <select value={rule.action} onChange={(event) => updateRule(rule.id, { action: event.target.value as RuleAction })}>
                  <option value="name">命名分组</option>
                  <option value="merge">合并分组</option>
                  <option value="ignore">忽略</option>
                </select>
                <input disabled={rule.action === 'ignore'} value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })} />
                <button className="icon-action" onClick={() => removeRule(rule.id)} type="button">删除</button>
              </div>
            ))}
            <div className="rule-row rule-draft">
              <span />
              <input placeholder="例如：calendar.google.com" value={ruleDraft.pattern} onChange={(event) => setRuleDraft({ ...ruleDraft, pattern: event.target.value })} />
              <select value={ruleDraft.matchMode} onChange={(event) => setRuleDraft({ ...ruleDraft, matchMode: event.target.value as RuleMatchMode })}>
                <option value="exact">完全匹配</option>
                <option value="rootDomain">根域名</option>
                <option value="suffix">域名后缀</option>
              </select>
              <select value={ruleDraft.action} onChange={(event) => setRuleDraft({ ...ruleDraft, action: event.target.value as RuleAction })}>
                <option value="name">命名分组</option>
                <option value="merge">合并分组</option>
                <option value="ignore">忽略</option>
              </select>
              <input disabled={ruleDraft.action === 'ignore'} placeholder="例如：工作日历" value={ruleDraft.value} onChange={(event) => setRuleDraft({ ...ruleDraft, value: event.target.value })} />
              <button className="icon-action" onClick={handleAddRule} type="button">添加规则</button>
            </div>
          </div>
        </section>

        <section className="settings-panel panel-wide json-section">
          <PanelHeading title="数据管理" description="导出设置用于备份，导入会覆盖当前 TabCat 设置。" />
          <textarea
            aria-label="设置 JSON"
            className="json-field"
            placeholder="把 TabCat 设置 JSON 粘贴到这里"
            value={settingsJson}
            onChange={(event) => {
              setSettingsJson(event.target.value);
              setSaveState('idle');
            }}
          />
          <div className="json-actions">
            <button className="secondary-action" onClick={handleExportSettings} type="button">导出设置</button>
            <button className="secondary-action" disabled={!settingsJson.trim() || saveState === 'saving'} onClick={() => void handleImportSettings()} type="button">导入设置</button>
          </div>
        </section>
      </div>

      {showOnboarding && (
        <div className="onboarding-backdrop" role="presentation">
          <section aria-labelledby="onboarding-title" aria-modal="true" className="onboarding-dialog" role="dialog">
            <div className="wizard-progress" aria-label={`新手引导第 ${wizardStep} 步，共 3 步`}>
              {[1, 2, 3].map((step) => (
                <span className={step <= wizardStep ? 'wizard-dot active' : 'wizard-dot'} key={step}>{step}</span>
              ))}
            </div>
            <p className="eyebrow">TabCat 新手引导</p>
            <h2 id="onboarding-title">让标签页管理更适合你的工作方式</h2>
            <p className="onboarding-lead">这里会介绍三项可以提升浏览效率的能力。每一步都会先说明它能解决什么问题，再由你决定是否启用；之后也可以随时在设置页修改。侧边标签页仍由 Chrome 原生控制。</p>

            {wizardStep === 1 && (
              <div className="wizard-content">
                <h3>第 1 步：让标签页更容易找到</h3>
                <div className="wizard-explanation">
                  <p><strong>为什么：</strong>标签页变多时，横向标签栏容易只剩图标或截断标题。改为纵向后，页面名称更容易看清，也更方便在大量页面中定位。</p>
                  <p><strong>怎么做：</strong>打开 Chrome 的“设置 → 外观”，找到“标签页位置”，选择“纵向”。Chrome 不允许扩展直接修改这个系统选项，所以需要你手动完成后确认。</p>
                </div>
                <button className="text-action" onClick={openChromeAppearanceSettings} type="button">打开 Chrome 外观设置</button>
                <PreviewImage alt="Chrome 外观设置中的标签页位置纵向选项" src="/onboarding/chrome-appearance.png" />
                <label className="toggle-field wizard-confirm">
                  <input checked={sideTabsConfirmed} type="checkbox" onChange={(event) => setSideTabsConfirmed(event.target.checked)} />
                  <span>我已经把 Chrome 标签页位置设置为纵向</span>
                </label>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="wizard-content">
                <h3>第 2 步：自动按网站分组</h3>
                <div className="wizard-explanation">
                  <p><strong>为什么：</strong>同一网站的页面放在一起后，你不用在一长串标签页里反复寻找页面，可以更快切换工作内容，也更容易保持当前任务的上下文。</p>
                  <p><strong>怎么做：</strong>根据你的习惯选择下面的分组依据、处理范围和整理方式。点击下一步后，TabCat 会保存并校验你的选择。</p>
                </div>
                <PreviewImage alt="按网站自动整理后的侧边标签页预览" src="/onboarding/grouping-settings.png" variant="portrait" />
                <div className="wizard-fields">
                  <strong>按你的习惯设置分组方式</strong>
                  <label className="toggle-field">
                    <input checked={settings.autoGroupNewTabs} type="checkbox" onChange={(event) => updateSetting('autoGroupNewTabs', event.target.checked)} />
                    <span>自动把新标签页加入网站分组</span>
                  </label>
                  <label className="field">
                    <span>分组依据</span>
                    <select value={settings.groupingMode} onChange={(event) => updateSetting('groupingMode', event.target.value as GroupingMode)}>
                      <option value="rootDomain">根域名（推荐）</option>
                      <option value="hostname">完整主机名</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>处理范围</span>
                    <select value={settings.scope} onChange={(event) => updateSetting('scope', event.target.value as GroupingScope)}>
                      <option value="currentWindow">当前窗口</option>
                      <option value="allWindows">所有窗口</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>同组至少需要几个页面</span>
                    <input min={2} type="number" value={settings.minGroupSize} onChange={(event) => updateSetting('minGroupSize', Math.max(2, Number(event.target.value)))} />
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.arrangeTabsAfterGrouping} type="checkbox" onChange={(event) => updateSetting('arrangeTabsAfterGrouping', event.target.checked)} />
                    <span>分组后把同组页面整理到一起</span>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.collapseNewGroups} type="checkbox" onChange={(event) => updateSetting('collapseNewGroups', event.target.checked)} />
                    <span>新建分组后自动折叠</span>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.includePinnedTabs} type="checkbox" onChange={(event) => updateSetting('includePinnedTabs', event.target.checked)} />
                    <span>允许固定标签页参与分组</span>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.groupUngroupedTabs} type="checkbox" onChange={(event) => updateSetting('groupUngroupedTabs', event.target.checked)} />
                    <span>把未分组页面放入“未分组”分组</span>
                  </label>
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="wizard-content">
                <h3>第 3 步：保持浏览器流畅，了解时间花在哪里</h3>
                <div className="wizard-explanation">
                  <p><strong>为什么：</strong>长时间不用的页面会持续占用内存，页面太多时可能让浏览器变慢。自动冻结可以释放暂时不用的页面资源，同时保护固定页、播放声音的页面和未保存表单的页面。</p>
                  <p><strong>怎么做：</strong>按你的使用习惯选择冻结时间、作用范围、保护规则和白名单。浏览时长统计会自动记录，并显示在设置页和插件弹出页；点击完成后，TabCat 会保存并校验你的选择。</p>
                </div>
                <PreviewImage alt="页面冻结后的效果预览" src="/onboarding/freezing-settings.png" variant="landscape" />
                <div className="wizard-fields">
                  <strong>按你的习惯设置冻结规则</strong>
                  <label className="toggle-field">
                    <input checked={settings.freezing.enabled} type="checkbox" onChange={(event) => updateFreezingSetting('enabled', event.target.checked)} />
                    <span>启用自动冻结</span>
                  </label>
                  <label className="field">
                    <span>闲置多久后冻结</span>
                    <div className="inline-field">
                      <input min={1} max={1440} type="number" value={settings.freezing.idleMinutes} onChange={(event) => updateFreezingSetting('idleMinutes', Math.min(1440, Math.max(1, Number(event.target.value))))} />
                      <span className="unit-label">分钟</span>
                    </div>
                  </label>
                  <label className="field">
                    <span>冻结方式</span>
                    <select value={settings.freezing.freezeMode} onChange={(event) => updateFreezingSetting('freezeMode', event.target.value as FreezeMode)}>
                      <option value="discard">释放内存，打开时由 Chrome 恢复</option>
                      <option value="placeholder">替换成冻结页，手动恢复</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>作用范围</span>
                    <select value={settings.freezing.scope} onChange={(event) => updateFreezingSetting('scope', event.target.value as FreezingScope)}>
                      <option value="allWindows">所有窗口</option>
                      <option value="currentWindow">当前窗口</option>
                    </select>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.freezing.keepPinnedTabs} type="checkbox" onChange={(event) => updateFreezingSetting('keepPinnedTabs', event.target.checked)} />
                    <span>保留固定标签页</span>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.freezing.keepAudibleTabs} type="checkbox" onChange={(event) => updateFreezingSetting('keepAudibleTabs', event.target.checked)} />
                    <span>保留正在播放声音的页面</span>
                  </label>
                  <label className="toggle-field">
                    <input checked={settings.freezing.keepDirtyForms} type="checkbox" onChange={(event) => updateFreezingSetting('keepDirtyForms', event.target.checked)} />
                    <span>保留有未保存表单改动的页面</span>
                  </label>
                  <label className="field">
                    <span>冻结白名单</span>
                    <textarea placeholder={'每行一个域名，例如：\ngmail.com\nnotion.so'} value={settings.freezing.whitelist} onChange={(event) => updateFreezingSetting('whitelist', event.target.value)} />
                  </label>
                </div>
              </div>
            )}

            <div className="onboarding-actions">
              {wizardStep > 1 && <button className="secondary-action" disabled={wizardBusy} onClick={() => setWizardStep((wizardStep - 1) as WizardStep)} type="button">上一步</button>}
              <button className="primary-action" disabled={wizardBusy} onClick={() => void verifyWizardStep()} type="button">
                {wizardBusy ? '校验中…' : wizardStep === 3 ? '完成并进入设置' : '校验并进入下一步'}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );

  async function refreshUsage(): Promise<void> {
    setUsageLoading(true);
    try {
      const state = (await browser.runtime.sendMessage({ type: 'tabcat:get-freezing-state' })) as FreezingState;
      setTodayUsage(state.todayUsage);
    } finally {
      setUsageLoading(false);
    }
  }
}

function PanelHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="section-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

function UsageList({ items, loading }: { items: UsageItem[]; loading: boolean }) {
  const total = items.reduce((sum, item) => sum + item.milliseconds, 0);

  if (loading) return <p className="empty-hint">正在读取统计…</p>;
  if (!items.length) return <p className="empty-hint">今天还没有可记录的网页浏览时长。</p>;

  return (
    <div className="usage-list">
      <div className="usage-total"><strong>{formatDuration(total)}</strong><span>今日总计</span></div>
      {items.slice(0, 6).map((item) => (
        <div className="usage-row" key={item.host}><span>{item.host}</span><strong>{formatDuration(item.milliseconds)}</strong></div>
      ))}
    </div>
  );
}

function PreviewImage({
  alt,
  src,
  variant = 'default',
}: {
  alt: string;
  src: string;
  variant?: 'default' | 'landscape' | 'portrait';
}) {
  return (
    <figure className={`preview-figure preview-${variant}`}>
      <a href={src} rel="noreferrer" target="_blank">
        <img alt={alt} src={src} />
      </a>
      <figcaption>点击图片查看大图</figcaption>
    </figure>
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

function createRuleId(): string {
  return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试。';
}

export default Options;
