# MVP Manual QA

Last automated check: 2026-12-28

## Automated Checks

```sh
pnpm test
pnpm compile
pnpm build
```

Latest local result:

- `pnpm test`: passed, 4 files and 67 tests.
- `pnpm compile`: passed.
- `pnpm build`: passed.

## Load The Extension

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select `.output/chrome-mv3`.
5. Pin TabCat from the extensions menu.

## First-Use Setup Guide

1. Install the unpacked extension for the first time and confirm Chrome automatically opens the TabCat options page with the onboarding URL.
2. Confirm step 1 explains that vertical tab navigation is a Chrome feature, not an extension-rendered tab strip.
3. Confirm each step includes a screenshot preview and that clicking it opens the larger image.
4. Try to continue without checking the confirmation box and confirm the wizard blocks progress.
5. Click `打开 Chrome 外观设置`, set Chrome's tab position to vertical, return to TabCat, check the confirmation box, and continue.
6. Confirm step 2 saves and verifies automatic root-domain grouping before showing step 3.
7. Confirm step 3 saves and verifies 30-minute automatic freezing before closing the wizard.
8. Click `查看新手引导` and confirm the three-step wizard can be reopened.

## Browsing-Time Statistics

1. Open ordinary web pages and keep one active while Chrome is focused for several minutes.
2. Open the popup and confirm “今日网页浏览时长” shows a total and domain rows.
3. Open the options page and confirm the same statistics appear under “今日网页浏览时长”.
4. Confirm pages are not counted while Chrome is idle or locked, and that statistics are stored locally.

## Merged Freezing

1. In TabCat settings, keep automatic freezing enabled, use a short temporary idle threshold, and keep the three protection options enabled.
2. Open two ordinary HTTP(S) pages, leave them inactive past the threshold, and use `立即冻结符合条件的页面` from the popup.
3. Confirm the popup reports checked, frozen, and skipped counts, and the browser reports discarded tabs when the discard mode is used.
4. Pin one tab, play audio in another, and edit a form in a third; confirm the protected tabs are skipped.
5. Add a domain to the freezing whitelist and confirm its inactive tabs are skipped.
6. Switch to the frozen-page mode, freeze a page, and confirm the TabCat frozen page restores the original URL when `恢复页面` is clicked.
7. If the old Tab Freezer sync fields exist, open TabCat once and confirm they are migrated into `tabcat:settings.freezing`.

## Chrome Native Side Tabs

1. In Chrome, open Settings → Appearance.
2. Set the tab position or side-tab navigation option to the left side if the installed Chrome version exposes that option.
3. Confirm TabCat does not create a second tab strip or claim this native navigation as an extension feature.

## Manual Scenarios

### Multiple Tabs For One Hostname

1. Open two or more ungrouped tabs from `https://github.com`.
2. Open the TabCat popup.
3. Click Group tabs.
4. Confirm Chrome creates one `github.com` tab group.
5. Confirm the popup reports one group and the expected tab count.

### Singleton Hostnames

1. Open one ungrouped tab from `https://example.com`.
2. Click Group tabs.
3. Confirm no group is created for `example.com`.
4. Confirm the popup reports the tab as skipped.

### Sibling Subdomains

1. Open one ungrouped tab from `https://docs.google.com`.
2. Open one ungrouped tab from `https://drive.google.com`.
3. Click Group tabs.
4. Confirm no `google.com` group is created.
5. Confirm the two singleton subdomains are skipped independently.

### Mixed Tab States

1. Open two ungrouped tabs from the same hostname.
2. Add one pinned tab from that hostname.
3. Add one already grouped tab from that hostname.
4. Click Group tabs.
5. Confirm only the ungrouped, unpinned tabs are grouped.
6. Confirm pinned and already grouped tabs are unchanged.

### Undo

1. Run Group tabs on a window with at least one eligible hostname group.
2. Open the TabCat popup.
3. Click Undo.
4. Confirm TabCat-created groups are removed.
5. Confirm tabs the user moved into another group after grouping are not ungrouped.

### Keyboard Shortcut

1. Open `chrome://extensions/shortcuts`.
2. Confirm TabCat exposes Group tabs using TabCat settings.
3. Trigger the shortcut.
4. Confirm it performs the same grouping behavior as the popup button.

### Automatic Grouping While A Page Is Loading

1. Enable `Auto group new tabs` and root-domain grouping.
2. Create an `apple.com` group containing an Apple website tab.
3. Open an ungrouped `https://appstoreconnect.apple.com` tab in the same window.
4. Confirm it joins the existing group while still loading, without clicking Group tabs.
5. Repeat with a slow-loading page or a URL change within the site; confirm it joins without waiting for loading to complete.
6. Disable automatic grouping, then repeat; confirm the new tab stays ungrouped.
7. Confirm ignored domains and already manually grouped tabs are not moved.
8. Confirm title changes and manually ungrouping a fully loaded tab do not immediately trigger automatic regrouping.
9. Confirm a site without an existing matching group still requires Group tabs to create one.

## Manual Follow-Up

This checklist requires a human to load `.output/chrome-mv3` in Chrome and verify visible tab-strip behavior. Automated checks do not prove Chrome's unpacked extension UI and tab strip interactions.
