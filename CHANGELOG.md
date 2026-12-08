# 變更紀錄（CHANGELOG）

本檔只記錄 Islet-zh-TW 分支自己的變更。上游功能的變更請見 https://github.com/goprocker/Islet/releases 。

## [2.6.16-zh-TW] - 2026-12-08

### 新增

- **Codex 用量超標通知**：即使「AI 程式開發」面板沒開，也會每 5 分鐘讀取一次 Codex 存在本機的方案用量（`~/.codex/sessions`）。5 小時或每週用量第一次超過 80% 和 95% 時，各跳一次通知；95% 的通知在「勿擾模式」下也會顯示。
  - 每個用量週期的每個門檻只通知一次，重置後重新計算。通知紀錄存在 `codex-limit-alerts.json`，重新啟動也不會重複通知。
  - 這項功能只讀本機檔案，不連網路。可在「設定」→「資訊」→「Codex 的 5 小時或每週用量超過 80% 或 95% 時通知我」關閉。
- **Claude 用量超標通知**：規則與 Codex 相同。用量來源是 AI 面板原本就會呼叫的 `api.anthropic.com/api/oauth/usage`，使用本機 Claude Code 的登入資訊；開啟後即使面板沒開，也會每 5 分鐘查詢一次。只有在 `~/.claude/.credentials.json` 存在時才會啟動。可在「設定」→「資訊」→「Claude 的 5 小時或每週用量超過 80% 或 95% 時通知我」關閉。
- 新增 `src/limit-alerts.js`，測試放在 `test/usage.test.js`。

## [2.6.15-zh-TW] - 2026-12-08

以上游 Islet 2.6.15（commit `5d4516b`）為基礎的第一個繁體中文版。

### 新增

- **繁體中文（台灣）介面**：659 個介面字串全部翻譯，預設語言為 zh-TW，並保留 English。
- **顯示語言設定**：「設定」→「外觀」→「顯示語言」，系統匣選單也有「顯示語言」子選單。切換後懸浮島、設定、歡迎畫面、系統匣選單和手機傳檔網頁會立即更新，不需要重新啟動。設定值存在 `config.json` 的 `language` 欄位。
- `src/i18n.js`：輕量 i18n 模組，沒有新增相依套件；`src/locales/en.json`、`src/locales/zh-TW.json`。
- 日期、時間、星期和數字依顯示語言格式化（`zh-TW`／`en-US`）。
- 字型堆疊加入 Microsoft JhengHei UI／Microsoft JhengHei 作為中文後備字型。
- 腳本：
  - `scripts/i18n-check.js`：檢查缺漏 key、未翻譯文字、佔位符與用語。
  - `scripts/lint.js`：語法、語系檔與 i18n 檢查。
  - `scripts/checksums.js`：產生 `SHA256SUMS.txt`。
- npm scripts：`lint`、`i18n:check`、`checksums`；`dist` 改為同時建置安裝版與免安裝版。
- GitHub Actions：
  - `zh-tw-ci.yml`：lint、i18n 檢查、測試、Windows x64 建置，並上傳 artifact。
  - `zh-tw-release.yml`：推送標籤後發行。
- 文件：`README.zh-TW.md`、`LOCALIZATION.md`、`UPSTREAM_SYNC.md`、`SECURITY_REVIEW.md`、`BUILD_REPORT.zh-TW.md`。

### 變更

- 獨立的應用程式識別：
  - appId `io.github.cheng-ching-wu.islet-zh-tw`、產品名稱 `Islet-zh-TW`、npm 套件名稱 `islet-zh-tw`。
  - 安裝路徑、userData 和更新快取都與官方版分開。
- 自動更新來源改為 `Cheng-Ching-Wu/Islet-zh-TW` 的 GitHub Releases，官方版的更新不會覆蓋本版本。
- 發行檔名改為 `Islet-zh-TW-Setup-x64.exe`／`Islet-zh-TW-Portable-x64.exe`。
- NSIS 安裝程式預設使用繁體中文（語言代碼 1028），也可選英文。
- 手機傳檔的防火牆規則改名為 `Islet-zh-TW Phone drop`。
- 系統匣提示文字改為「Islet 繁體中文版」。
- 歌詞查詢（lrclib）的 User-Agent 改為本分支網址。
- 上游的 `ci.yml`、`release.yml` 加上條件，只在 goprocker/Islet 執行。
- 五個測試檔在 vm 沙箱中注入 `tr`：`clip-history`、`dev-tools`、`search`、`shelf-main`、`toasts`；`settings-form` 則注入 `I18N`。測試內容本身沒有更動。

### 未變更

- 所有功能、介面配置、動畫、效能設定與 Electron 安全設定。
- 相依套件版本。
- 網路請求：沒有新增，也沒有移除。詳見 `SECURITY_REVIEW.md`。
