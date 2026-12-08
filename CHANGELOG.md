# 變更紀錄（CHANGELOG）

本檔只記錄 Islet-zh-TW 分支自己的變更。上游功能的變更請見 https://github.com/goprocker/Islet/releases 。

## [2.6.20-zh-TW] - 2026-12-08

### 新增

- **桌面便利貼**：筆記改成便利貼，可以有多張（最多 50 張），每張可以選顏色（黃、綠、藍、粉紅、紫、灰）。
  - 在懸浮島的「便利貼」面板按「釘到桌面」，便利貼會變成桌面上的獨立小視窗，可拖曳、調整大小，位置會記住，下次啟動時還原。
  - 桌面便利貼的標題列有：換顏色、保持在最上層（開／關）、收合成標題列、新增便利貼、從桌面收回。
  - 內容只存在本機的 `stickies.json`，不會傳到任何地方。
  - 第一次啟動時，原本的筆記（`notes.txt`）會轉成第一張便利貼；`notes.txt` 保留不刪。
- **待辦清單**：Dock 新增「待辦」工具。可新增、勾選完成、點文字編輯、刪除、拖曳排序；已完成的項目收在可展開的「已完成」群組，可一鍵清除。最多 100 項，存在本機的 `todos.json`。
- 萬用搜尋可以用「便利貼」「待辦」找到這兩個工具；便利貼的每一行仍可在搜尋中複製。

## [2.6.19-zh-TW] - 2026-12-08

### 變更

- **輸入時懸浮島不會縮小**：游標在懸浮島的輸入框裡（筆記、搜尋等）時，滑鼠移出懸浮島也不會收起。按 Esc、按快捷鍵或點懸浮島以外的地方，仍會照常收起；游標離開輸入框、滑鼠也不在懸浮島上時，0.4 秒後收起。

## [2.6.18-zh-TW] - 2026-12-08

2.6.17 未發行，其內容併入本版。

### 修正

- **寫筆記寫到一半，懸浮島被 AI agent 關掉**：agent 狀態變成「等待你」或「完成」時，懸浮島會自動「探出來」4 秒再收起。如果懸浮島原本就開著（例如用快捷鍵打開筆記，滑鼠放在別處打字），4 秒後也會被收起，面板跟著關掉。
  - 現在懸浮島已經打開，或游標在懸浮島裡的輸入框時，自動探出不會再啟動收起計時。
  - 權限詢問結束後，只有當初是權限卡片自己打開的懸浮島才會自動收起。

### 2.6.17 的內容（未單獨發行）

#### 修正

- **Claude 方案用量常常只顯示 token 數**：原因是 `api.anthropic.com` 的用量查詢回傳 429（限流），Islet 拿不到百分比就退回顯示本機 token 數。
  - 最短查詢間隔從 60 秒改為 3 分鐘；遇到 429 時等待時間加倍，最長 30 分鐘。
  - 查詢失敗時繼續顯示最後一次成功取得的百分比，卡片標題標「X 分鐘前更新」。這筆資料存在 `claude-plan.json`，重新啟動也還在。如果重置時間已過，那一格會改顯示「已重置」。
  - 限流時，Claude 區塊會顯示「Anthropic 限流中 · X 後重試」；登入過期時也會說明原因。
- AI 面板開著時每 30 秒重畫一次，「X 分鐘前更新」和重試倒數會跟著更新。

#### 新增

- **Codex 用量改從 chatgpt.com 取得**：之前只讀這台電腦的 Codex 紀錄，看不到 ChatGPT 應用程式、雲端任務和其他裝置的用量，而且只在有模型回覆時更新。現在使用 Codex 的登入資訊（`~/.codex/auth.json`），向 Codex 自己查用量的同一個網址查詢，數字應與 ChatGPT 應用程式一致。
  - 最短每 3 分鐘查一次，被限流時加倍等待；查詢失敗時退回本機紀錄，並在區塊中說明原因與重試時間。
  - 可在「設定」→「資訊」→「從 chatgpt.com 取得 Codex 用量」關閉。
  - 這是 OpenAI 沒有公開的 API，回應格式是依 Codex 程式內的欄位名稱撰寫，**尚未以實際回應驗證**。
- 「設定」→「資訊」底部顯示目前版本（「Islet-zh-TW 版本 2.6.x」）。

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
