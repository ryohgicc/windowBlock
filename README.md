# TabCat Extension

TabCat 是一个隐私优先的 Chrome 标签页整理扩展。它可以把未分组标签页按域名归入 Chrome Tab Groups，也可以通过 `Cmd+Shift+K` 打开类似 Raycast 的标签页搜索入口，在大量已打开标签页之间快速跳转。
它还可以自动释放长期闲置标签页占用的内存，并提供首次使用设置向导。

TabCat 基于 WXT、React 和 TypeScript 构建。当前版本专注本地整理、快速搜索和可配置规则，不包含远程 AI 调用，也不会主动把标签页标题、URL 或配置发送到外部服务。

本项目 fork 自 [tabcat-extension](https://github.com/yunyu950908/tabcat-extension)，当前版本在其基础上继续开发，并整合了标签页分组、自动冻结、浏览时长统计和新手引导等功能。

## 核心功能

- 一键分组：把未分组标签页按 root domain 或完整 hostname 聚合到 Chrome Tab Groups。
- 自动网站分组：新标签创建、开始加载、网址变化或加载完成时，尝试加入当前窗口唯一匹配的网站分组；没有匹配分组但同网站页面达到最小数量时，自动创建分组。“未分组”里的页面也会参与重新归类，冻结页按原始网址匹配，不拆散其他手动分组。
- 分组整理：支持把 grouped tabs 靠左、ungrouped tabs 靠右，并尽量保持原始相对顺序。
- 幂等操作：重复执行 Group tabs 会复用或合并已有同域名分组，避免生成多个同名 group。
- 快速搜索跳转：用 `Cmd+Shift+K` 打开悬浮搜索框，搜索标题、URL、域名和 group title。
- 分组操作：支持 Collapse all、Expand all、Undo 和 Ungroup all。
- 可配置规则：支持忽略域名、最小分组数量、窗口范围、固定标签页、规则命名/合并/忽略，以及配置导入导出。
- 自动冻结：按闲置时间冻结后台标签页，支持释放内存或替换成冻结页，并保护固定页、播放声音页、有表单改动的页面和白名单页面。
- 新手引导：首次安装后自动打开三步向导，每一步完成并通过校验后才能继续；向导会引导你开启 Chrome 自带的侧边标签页导航、TabCat 根域名分组和自动冻结。
- 浏览时长统计：设置页和插件弹出页显示今日总时长及按域名统计的前几名网站，数据只保存在本地浏览器。
- 设置预览：新手引导的三步分别提供 Chrome 外观、自动分组和自动冻结的截图预览，点击缩略图可以查看大图。

## 配置成“侧边分组 + 自动冻结”

TabCat 负责分组和冻结；纵向标签页导航是 Chrome 自带功能，不由 TabCat 伪造。首次安装扩展后会自动打开三步向导，也可以随时点击“查看新手引导”重新查看。

推荐配置：

1. 在 Chrome 菜单进入“设置 → 外观”，将“标签页位置”设为“纵向”。
2. 在 TabCat 新手引导中完成自动分组校验；设置页里对应的是“自动把新标签页加入网站分组”和“根域名”。
3. 需要更紧凑的效果时打开 `Collapse new groups`。
4. 打开“自动冻结”，闲置时间先设为 30 分钟，冻结方式选择“释放内存”。
5. 保留“固定标签页”“正在播放声音的标签页”“有表单改动的标签页”三个保护项。

## TL;DR 安装（Release ZIP）

不想从源码构建时，直接使用 GitHub Release 里的 Chrome 扩展压缩包：

1. 打开 [TabCat latest release](https://github.com/ryohgicc/windowBlock/releases/latest)。
2. 下载最新 release assets 里的 `tabcat-extension-*-chrome.zip`。
3. 解压到一个长期保留的位置，例如 `~/Applications/TabCat` 或 `~/Downloads/tabcat-extension`。
4. 在 Chrome 打开 `chrome://extensions`。
5. 开启 Developer mode。
6. 点击 Load unpacked。
7. 选择刚才解压后的扩展目录，也就是包含 `manifest.json` 的目录。
8. 可选：把 TabCat 固定到浏览器工具栏。

可以把下面这段直接交给 LLM 或本机自动化 agent：

```text
请帮我安装 TabCat Chrome 扩展。打开 https://github.com/ryohgicc/windowBlock/releases/latest，下载最新 release assets 中名为 tabcat-extension-*-chrome.zip 的压缩包，解压到一个长期保留的位置，然后在 Chrome 的 chrome://extensions 页面开启 Developer mode，点击 Load unpacked，选择解压后包含 manifest.json 的目录。不要从源码构建，也不要运行 pnpm install/pnpm build；只使用 release zip 安装。安装完成后把 TabCat 固定到工具栏，并提醒我后续更新时需要重新下载新版 release zip、解压覆盖或换目录后在 chrome://extensions 中 reload。
```

注意：Chrome 不能直接安装未上架商店的 `zip`；需要先解压，再通过 Load unpacked 加载解压后的目录。

如果要发给投放同事使用，可以直接转发 [TabCat 同事使用指南](docs/同事使用指南.md)。

## 示例

<img width="1706" height="999" alt="TabCat popup and tab grouping example" src="https://github.com/user-attachments/assets/aa0f82ba-249d-45a2-b66c-5d39a7db28a5" />

<img width="1920" height="999" alt="TabCat settings example" src="https://github.com/user-attachments/assets/fcf088c8-7b46-4b22-986c-017fae5583e6" />

## 隐私优先

TabCat 的默认边界是“只在浏览器本地工作”：

- 不声明 `host_permissions`，不会长期获得所有网站的访问权限。
- 不读取网页正文、cookies 或网络请求。启用“保留有表单改动的标签页”时，内容脚本只在本地记录表单控件初始值与当前值，用于判断是否有未保存改动，不上传这些值。
- TabCat 自身不向任何外部服务上传 tab 标题、URL、favicon、group 信息或用户配置。
- 不包含远程 LLM、分析埋点或第三方数据同步逻辑。
- 设置写入 Chrome 提供的 `storage.sync`；是否跨设备同步由用户的 Chrome 同步策略决定。
- 最近一次分组操作只写入 `storage.session`，用于支持 Undo。

TabCat 使用的 Chrome 权限：

- `tabs`：读取 tab 标题、URL、favicon、窗口和分组状态，并激活目标 tab。
- `tabGroups`：创建、更新、移动、折叠和展开 Chrome Tab Groups。
- `storage`：保存用户设置和最近一次分组操作。
- `scripting` + `activeTab`：用户显式触发 tab switcher 时，在当前活动页面临时创建悬浮搜索入口。
- `alarms` + `idle`：定时检查闲置标签页，并在用户离开设备时暂停停留时长统计。
- 内容脚本匹配网页页面：仅用于本地判断表单是否发生改动；不会读取或上传页面内容。

## `Cmd+Shift+K` 的工作原理

快捷键默认在 manifest 中声明为 `Ctrl+Shift+K`；在 macOS 上，Chrome 通常会以 `Cmd+Shift+K` 的形式注册和展示。可以在 `chrome://extensions/shortcuts` 中查看或修改。

触发后流程如下：

1. Chrome 把 `open-tab-switcher` command 发送给 MV3 background service worker。
2. Background 查询当前活动 tab，并生成一次性的 overlay close token。
3. TabCat 优先通过 `activeTab` + `scripting` 在当前页面执行一小段脚本，只负责创建 Shadow DOM 容器和 extension iframe。
4. 真正的搜索界面运行在 TabCat 自己的 extension 页面里；它通过 `tabs` 和 `tabGroups` API 读取已打开 tabs，在本地内存中过滤、排序和展示结果。
5. 选中结果后，TabCat 只调用 `tabs.update` 和 `windows.update` 激活目标 tab/window。
6. 按 Escape、点击遮罩或跳转完成后，overlay 会通过带 token 的消息关闭。
7. 如果当前页是 `chrome://`、Chrome Web Store 等不允许脚本注入的受限页面，TabCat 会自动回退到独立 popup window。

这个设计的重点是：快捷键由 Chrome extension command 触发，不依赖网页里的全局键盘监听；页面注入只发生在用户按下快捷键之后，并且注入脚本不读取页面内容。

## 从源码本地加载

```sh
pnpm install
pnpm build
```

然后在 Chrome 中加载构建结果：

1. 打开 `chrome://extensions`。
2. 开启 Developer mode。
3. 点击 Load unpacked。
4. 选择仓库里的 `.output/chrome-mv3` 目录。
5. 可选：把 TabCat 固定到浏览器工具栏。

每次代码更新后，重新执行 `pnpm build`，再在 `chrome://extensions` 中点击扩展的 reload。

## 使用方式

点击 TabCat 图标会打开 popup：

- “按网站分组”：按当前配置分组未分类页面。
- “折叠全部” / “展开全部”：折叠或展开当前范围内的标签页分组。
- “撤销上次操作”：撤销最近一次由 TabCat 创建或加入的分组操作。
- “取消所有分组”：拆散当前范围内的标签页分组。
- “设置与新手引导”：打开设置页。
- `自动冻结`：显示已冻结数量，并可立即检查并冻结符合条件的后台页面。
- “今日网页浏览时长”：显示今日总计和按域名排行。

快捷键：

- `Cmd+Shift+K`：打开 tab switcher；Windows/Linux 默认通常为 `Ctrl+Shift+K`。
- `Alt+Shift+G`：按当前配置执行 Group tabs。

Tab switcher 支持：

- 搜索标题、URL、hostname/root domain 和 group title。
- 使用 Up/Down 选择结果，Enter 跳转。
- Escape 关闭搜索框。
- 在受限页面自动回退到独立 popup window。

## 设置

设置页可从插件弹出页的“设置与新手引导”打开：

- “分组依据”：按根域名或完整主机名分组。
- “处理范围”：处理当前窗口或所有窗口。
- “同组至少需要几个页面”：达到指定数量才创建新分组；已有匹配分组时，单个新页面也可以加入。
- “分组后把同组页面整理到一起”：分组后整理顺序。
- “自动把新标签页加入网站分组”：页面创建或导航时加入匹配分组，或在同网站页面达到最小数量后新建分组；“未分组”里的页面也会被重新归类。更新后可点击“按网站分组”，立即重新整理已有页面。
- “允许固定标签页参与分组”：允许固定页面参与分组。
- “新建分组后自动折叠”：新建或更新分组后自动折叠。
- “不参与分组的域名”：跳过指定域名。
- “高级域名规则”：按顺序执行命名、合并或忽略规则。
- “数据管理”：导入或导出 JSON 设置。
- `自动冻结`：设置闲置分钟数、冻结方式、作用范围、保护项和白名单。
- “今日网页浏览时长”：查看今日总计和按域名排行。

如果旧版 `Tab Freezer` 使用过同步设置，首次打开 TabCat 时会自动迁移 `enabled`、闲置分钟数、冻结方式、作用范围、保护项和白名单；原来的独立字段会被清理，TabCat 使用新的嵌套配置保存。

## 开发

常用命令：

```sh
pnpm dev
pnpm compile
pnpm test
pnpm build
pnpm zip
```

- `pnpm dev`：启动 WXT 开发模式。
- `pnpm compile`：TypeScript 类型检查。
- `pnpm test`：运行 Vitest 单元测试。
- `pnpm build`：构建 Chrome MV3 版本到 `.output/chrome-mv3`。
- `pnpm zip`：生成可发布压缩包。

发布流程：推送到 `main` 且版本号递增时，GitHub Actions 会构建安装包并发布 Release；推送匹配版本号的标签也会触发发布。如果该版本标签已经指向同一提交，会复用标签；若指向其他提交，则停止发布，避免覆盖错误版本。修改发布流程后不需要提高插件版本号。

手动验证步骤见 [docs/mvp-manual-qa.md](docs/mvp-manual-qa.md)。
