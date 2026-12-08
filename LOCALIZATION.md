# 在地化說明（LOCALIZATION）

本文件說明 Islet-zh-TW 的 i18n 架構、翻譯檔格式、用語規範，以及如何檢查缺漏。

## 架構

| 檔案 | 用途 |
| --- | --- |
| `src/i18n.js` | 輕量 i18n 模組，沒有任何第三方相依套件。主程序用 `require` 載入，視窗頁面用 `<script>` 載入後掛在 `window.I18N`。 |
| `src/locales/en.json` | 英文目錄，列出所有 key。key 就是英文原文，值通常與 key 相同。 |
| `src/locales/zh-TW.json` | 繁體中文（台灣）翻譯。 |
| `scripts/i18n-check.js` | 缺漏 key 與未翻譯文字檢查。 |
| `scripts/i18n-ignore.json` | 經人工確認「不是介面文字」的字串，例如處理程序名稱、時區、內部錯誤、CSS class。 |

支援的語言只有 `zh-TW`（預設）和 `en`。本分支不提供簡體中文。

### key 的設計

key 直接使用英文原文（gettext 風格），例如：

```js
tr("Edited {file}", { file })                       // → 已編輯 {file}
trn("{n} file", "{n} files", count, { n: count })   // 依數量選單複數
```

這樣設計的好處：

- 上游新增或修改英文文字時，只要把它包進 `tr()`，差異很小。
- 缺翻譯時會自動顯示英文原文，**絕不會顯示空白或 key 代號**。

少數同一英文在不同情境意思不同時，會用帶括號說明的 key 區分。例如 `"Clear (weather)"` 的英文值是 `Clear`，中文是「晴朗」；按鈕上的 `"Clear"` 則譯為「清除」。

### 執行時流程

1. 主程序讀取 `config.language`，預設 `zh-TW`，再載入對應的 JSON。
2. 每個視窗的 preload 以 `ipcRenderer.sendSync("i18n:get")` 取得 `{ lang, strings }`。
3. HTML 的靜態文字由 `I18N.translateDom(document)` 就地翻譯：文字節點，以及 `title`、`placeholder`、`aria-label`、`alt`、`label` 屬性。英文原文會保存在 WeakMap 中，切換語言時可以還原或改譯。標有 `data-no-i18n` 的元素不會被翻譯，例如語言選單本身。翻譯時也會一併設定 `<html lang>`（`zh-Hant-TW` 或 `en`）。
4. 程式產生的文字一律經過 `tr()`。
5. 使用者切換語言時，主程序執行 `applyLanguage()`：它會廣播 `lang` 事件給所有視窗，並重建系統匣選單。各頁面的 `onLang` 處理器會重新翻譯靜態文字，並重繪動態內容，例如時鐘、暫存區、剪貼簿、搜尋結果和 AI 狀態。整個過程不需要重新啟動。
6. 日期、時間與數字使用 `I18N.locale()` 格式化：中文為 `zh-TW`，英文為 `en-US`。

### 刻意不翻譯的部分

- 品牌與產品名稱：Islet、Spotify、GitHub、Claude Code、Codex、Windows 等。
- 程式碼、API 名稱、CLI 指令、檔案路徑、設定 key（例如 `weatherCity`）。
- 使用者自己的資料：筆記、剪貼簿內容、檔名、行事曆事件、歌名。
- 計時器標籤在內部仍保存英文（例如 `Focus`），因為程式以 `/focus/i` 判斷專注模式；只有顯示時才翻譯。
- 世界時鐘的城市在設定中以英文儲存，顯示時才翻譯。

## 用語規範（台灣慣用）

| 英文 | 使用 | 避免 |
| --- | --- | --- |
| Settings | 設定 | 設置 |
| Clipboard | 剪貼簿 | 剪貼板 |
| File / Folder | 檔案 / 資料夾 | 文件 / 文件夾 |
| Memory | 記憶體 | 內存 |
| Software | 軟體 | 軟件 |
| Network | 網路 | 網絡 |
| Information | 資訊 | 信息 |
| Default | 預設 | 默認 |
| Enable / Disable | 啟用 / 停用 | 禁用 |
| Save / Load | 儲存 / 載入 | 保存 / 加載 |
| Delete | 刪除 | |
| Shortcut | 快捷鍵 | 快捷方式 |
| Notification | 通知 | |
| Screen | 螢幕 | 屏幕 |
| Video / Audio | 影片 / 音訊 | 視頻 / 音頻 |
| Application | 應用程式 | 應用程序 |
| Process | 處理程序 | 進程 |
| Log | 紀錄 | 日誌 |
| Account | 帳號 | 賬號 |
| Pin | 釘選 | 置頂 |
| Refresh | 重新整理 | 刷新 |
| Sticky Notes | 電子便籤 | 便簽 |
| System tray | 系統匣 | 系統托盤 |
| Registry | 登錄檔 | |
| Shelf（本程式的檔案暫存工具） | 暫存區 | |
| Phone drop | 手機傳檔 | |

`scripts/i18n-check.js` 的 `AVOID` 清單會自動攔截「避免」欄的用語。

中文標點使用全形（，。：「」）。字型堆疊加入「Microsoft JhengHei UI」與「Microsoft JhengHei」作為中文後備字型。

## 檢查與維護

```powershell
npm run i18n:check                        # 報告；有缺漏時以代碼 1 結束
node scripts/i18n-check.js --write        # 把原始碼中新出現的 key 加進 en.json
node scripts/i18n-check.js --strict       # 疑似未包 tr() 的英文字串也視為失敗
node scripts/i18n-check.js --write-ignore # 人工確認後，把剩下的疑似字串記為非介面文字
```

檢查項目：

1. **原始碼使用但 en.json 沒有的 key**：來源是 `tr()`／`trn()` 的字面字串和 HTML 靜態文字。
2. **zh-TW.json 沒有翻譯的 key**：執行時會顯示英文。
3. **佔位符不一致**：例如原文有 `{n}`，譯文卻漏掉或拼錯。
4. **應避免的用語**。
5. **疑似未翻譯的英文字串**：UI 檔案中沒有包 `tr()`、也不是已知 key 的字串，僅供參考。
6. **過期的 zh-TW 條目**：en.json 已沒有的 key，可安全刪除。

CI（`.github/workflows/zh-tw-ci.yml`）會在每次 push 時執行 `npm run lint` 與 `npm run i18n:check`。

### 新增一段介面文字

1. 在程式中寫 `tr("English text")`；若有變數，寫成 `tr("Saved {n} files", { n })`。
2. 執行 `node scripts/i18n-check.js --write`，en.json 會自動加入這個 key。
3. 在 `src/locales/zh-TW.json` 加入翻譯。
4. 執行 `npm run i18n:check`，確認結果是 100%。

透過表格或變數間接傳給 `tr()` 的文字（例如寵物台詞、城市名稱、狀態標籤）無法自動擷取，需要手動加進 en.json。

## 目前完成度

- 659 個 key，zh-TW 翻譯 659 個（100%）。
- 涵蓋範圍：懸浮島（各工具面板、狀態、提示、空白與載入狀態）、設定視窗、歡迎畫面、系統匣選單、右鍵選單、對話框、錯誤訊息、通知、手機傳檔網頁，以及 NSIS 安裝程式（使用 electron-builder 內建的 zh_TW 語系）。
- 尚未翻譯：
  - 使用手冊 `Islet-Guide.pdf` 仍是英文。
  - 官網 `landing/` 不在本分支的發行範圍內，維持上游原樣。
  - Claude Code／Codex hook 腳本（`hooks/`）在 Islet 視窗之外執行，不在翻譯範圍內。
