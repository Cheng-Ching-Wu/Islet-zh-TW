# 安全審查（SECURITY_REVIEW）

審查日期：2026-12-08。範圍：本分支相對於上游 goprocker/Islet（版本 2.6.15）的所有修改，以及既有的網路請求與資料儲存。

## 結論

- 在地化修改**沒有新增任何網路請求、遙測、使用者行為追蹤或雲端同步**。
- 唯一的例外是使用者要求加入的「Claude 用量超標通知」：它讓既有的 `api.anthropic.com` 用量查詢在 AI 面板關閉時也每 5 分鐘執行一次。查詢內容和目的地都與原本相同，只送出 Claude Code 既有的權杖，可在設定中關閉。
- 使用者要求加入的「從 chatgpt.com 取得 Codex 用量」（預設開啟）：讀取 `~/.codex/auth.json` 裡 Codex 的 ChatGPT 登入權杖，向 `chatgpt.com/backend-api/wham/usage` 查詢方案用量。這是 Codex 自己查用量時用的網址，但 OpenAI 沒有公開文件，可能改版失效。權杖只送往 chatgpt.com；Islet 不會更新或儲存權杖；查詢最多每 3 分鐘一次，被限流時逐次加倍等待，最長 30 分鐘。關閉後只讀本機紀錄，不連網路。
- 執行時相依套件（`dependencies`）沒有新增。使用者在 2026-12-08 明確選擇讓桌面便利貼「比照 PinNote，邊打邊排版」，因此新增了**開發用**套件（`devDependencies`）：Tiptap 3（`@tiptap/core`、`@tiptap/pm`、`@tiptap/starter-kit`、`@tiptap/extension-list`、`@tiptap/extension-highlight`、`@tiptap/extensions`、`@tiptap/markdown`）與 `esbuild`。
  - 它們只用來把便利貼編輯器打包成 `renderer/vendor/sticky-editor.js`（約 550KB）；electron-builder 不會打包 devDependencies，安裝檔只多出這一個檔案。
  - 打包進去的 36 個套件都是 MIT 授權，授權全文一起附在 `renderer/vendor/THIRD-PARTY-NOTICES.txt`。
  - CI 會重新打包並比對，打包結果和原始碼不一致時就失敗。
  - 編輯器不發出任何網路請求，不使用 `eval`，在原本的 CSP（`default-src 'self'`）下執行。
- 沒有移除任何既有功能所需的網路連線。
- 剪貼簿、筆記、檔案內容不會被本分支傳送到任何外部服務。翻譯完全在本機進行，語系檔隨程式一起打包。
- Electron 安全設定維持上游原樣，沒有更動。
- 沒有要求額外的系統管理員權限。安裝版和上游一樣採全機安裝，需要管理員權限，原因是寫入 Program Files 和新增手機傳檔的防火牆規則。免安裝版不需要管理員權限。
- 沒有偽造程式碼簽章。發行檔**未簽章**，README 與 Release 說明都已明確標示。

## 本分支的修改與安全相關性

| 修改 | 安全影響 |
| --- | --- |
| `src/i18n.js`：純字串查表與 DOM 文字替換 | 只修改文字節點的 `nodeValue` 和指定屬性（title、placeholder、aria-label、alt、label），**不使用 `innerHTML`**，不會引入 XSS。翻譯值沒有被當成 HTML 解析。 |
| `ipcMain.on("i18n:get")`：同步 IPC | 只回傳語言代碼和字串表，不接受任何參數，也不讀取使用者指定的檔案。 |
| preload 新增 `i18n()`、`onLang()` | 透過 `contextBridge` 暴露，只傳遞語言資料，沒有開放 Node API。 |
| `config.language` | 由 `i18n.normalize()` 限制在 `zh-TW`／`en`；`config-check.js` 也會驗證。 |
| 手機傳檔頁面的翻譯 | 翻譯字串以 `JSON.stringify` 注入頁內的 script，並把 `<` 跳脫，避免 `</script>` 截斷。頁面原有的 HMAC 驗證機制沒有變動。 |
| 防火牆規則改名 | 規則內容相同（入站、僅私人網路設定檔、以程式路徑限定），只改名稱，避免與官方版互相刪除。 |
| `src/lyrics.js` User-Agent | 只把識別字串改成本分支網址，請求內容不變。 |
| 桌面便利貼（`src/sticky-windows.js`、`renderer/sticky.*`） | 每張便利貼是獨立的無框視窗，使用 `sticky-preload.js`，同樣透過 `contextBridge`、沒有開放 Node API，並套用與其他視窗相同的 `window-guard`（禁止導覽、禁止開新視窗）。視窗只能讀寫自己那一張便利貼：由主程序依傳送者的 webContents 判斷，不採信視窗送來的 id。 |
| 便利貼的 Markdown 編輯器（Tiptap） | Markdown 先轉成 HTML，再由 ProseMirror 依固定的 schema 解析；schema 以外的標籤（例如 `<script>`、`<img>`、`<iframe>`）會被捨棄，不會執行。點連結不會在便利貼視窗內導覽；Ctrl+點一下時，主程序只用系統瀏覽器開啟 `https:`、`http:`、`mailto:` 連結，其他協定一律忽略。 |
| 取色器「從螢幕取色」（`src/screen-picker.js`、`renderer/picker.*`） | Electron 沒有實作 EyeDropper，所以改由主程序用 Electron 內建的 `desktopCapturer` 截取每個螢幕，再用全螢幕視窗顯示凍結畫面供使用者點選。只有使用者按下「從螢幕取色」時才截圖；截圖只放在記憶體，取色結束（點選、Esc、右鍵或切換到其他程式）就丟棄，不寫入檔案也不傳送到任何地方。取色視窗使用 `picker-preload.js`，只能取得自己那個螢幕的截圖並回報點選位置，像素由主程序讀取；並套用與其他視窗相同的 `window-guard`。 |
| `.github/workflows/zh-tw-*.yml` | `permissions` 最小化：CI 為 `contents: read`，發行為 `contents: write`。action 都固定到 commit SHA，與上游相同。不使用任何第三方 secret。 |

## 既有的網路請求（上游原有，本分支未變更）

| 目的地 | 用途 | 觸發條件 | 傳送的資料 |
| --- | --- | --- | --- |
| `geocoding-api.open-meteo.com`、`api.open-meteo.com` | 天氣 | 有設定城市（`weatherCity`）時定期查詢 | 城市名稱、經緯度 |
| `lrclib.net` | 歌詞 | 播放音樂並開啟歌詞時 | 歌名、歌手、專輯、長度 |
| `accounts.spotify.com`、`api.spotify.com` | Spotify 控制 | 只有使用者自行填寫 Client ID 並登入後 | OAuth PKCE 權杖、播放控制指令 |
| `api.anthropic.com/api/oauth/usage` | 顯示 Claude 方案用量；用量超標通知 | 開啟 AI 面板時；另外，啟用「Claude 用量超標通知」（預設開啟）時每 5 分鐘一次。兩者都需要本機有 Claude Code 登入資訊 | Claude Code 既有的 OAuth 權杖，只送往 api.anthropic.com |
| `registry.npmjs.org` | 檢查 Claude Code／Codex 等 CLI 是否有新版 | 定期 | 套件名稱 |
| `chatgpt.com/backend-api/wham/usage`（本分支新增） | 顯示 Codex 方案用量（含其他裝置）；Codex 用量超標通知 | 啟用「從 chatgpt.com 取得 Codex 用量」時：開啟 AI 面板時，以及背景每 5 分鐘一次；最短間隔 3 分鐘 | Codex 既有的 ChatGPT 登入權杖與帳號 ID，只送往 chatgpt.com |
| 使用者設定的 iCal 網址 | 行事曆 | 有設定 iCal 網址時 | 只有 GET 該網址 |
| GitHub（經由本機 `gh` CLI） | GitHub 通知、PR／部署狀態 | 已安裝並登入 `gh` 時 | 由 `gh` 自行處理驗證 |
| GitHub Releases：**Cheng-Ching-Wu/Islet-zh-TW** | 自動更新 | 安裝版啟動時和每 6 小時 | 下載 `latest.yml` 和安裝檔。**本分支已改為指向自己的 repo**，不會下載官方版。 |
| 本機 `127.0.0.1:47321` | 接收 Claude Code／Codex hook 事件 | 常駐 | 僅限本機，並以 `~/.islet-hook-token` 驗證 |
| 區域網路（隨機連接埠） | 手機傳檔 | 使用者開啟手機傳檔時 | 手機上傳的檔案。以 QR code 內的金鑰做 HMAC 驗證；防火牆僅允許私人網路 |

## 資料儲存位置

安裝版的 userData 為 `%APPDATA%\Islet-zh-TW`；從原始碼以 `npm start` 執行時為 `%APPDATA%\islet-zh-tw`。兩者都與官方版的資料夾分開。

| 檔案 | 內容 |
| --- | --- |
| `config.json` | 所有設定，包含新的 `language` |
| `stickies.json` | 便利貼（文字、顏色、是否釘到桌面、視窗位置與大小）。檔案損毀時會先另存為 `stickies.broken-<時間>.json` 再重新開始 |
| `notes.txt` | 舊版筆記內容。第一次啟動新版時轉成第一張便利貼，之後不再寫入，檔案本身保留不刪 |
| `todos.json` | 待辦清單（文字、是否完成、順序） |
| `clip-pins.json` | 釘選的剪貼簿項目；未釘選的剪貼簿紀錄只保存在記憶體中 |
| `shelf.json` | 暫存區的檔案路徑清單 |
| `links.json` | 連結工具儲存的網址 |
| `focus.json` | 專注紀錄（保留 60 天） |
| `weather.json` | 天氣快取 |
| `spotify-token.json` | Spotify 權杖；系統支援時以 Electron `safeStorage`（Windows DPAPI）加密，不支援時為明文（上游行為） |
| `agent-updates.json`、`banners.json`、`lid-awake.json` | 狀態旗標 |
| `codex-limit-alerts.json`、`claude-limit-alerts.json` | 用量通知已通知過的門檻（只有週期與等級，沒有其他內容） |
| `pets\<id>\` | 使用者匯入的自訂寵物 |
| `hooks-set`、`codex-hooks-set`、`build-hooks-set`、`login-set*` | 首次執行的設定旗標 |

使用者家目錄中的檔案：

- `~/.islet-hook-token`：hook 驗證權杖。
- `~/.claude/settings.json`、`~/.codex/`：首次執行時加入 Islet 的 hook 設定。這是上游原有行為；可在設定中移除。

## 已知風險與限制

- **未簽章**：SmartScreen 會警告。本分支不嘗試繞過 SmartScreen，也不宣稱已簽章。
- **與官方版同時執行**：兩者使用相同的 hook 連接埠（47321）和 `~/.islet-hook-token`。同時執行時，後啟動的一方無法接收 AI hook 事件，Claude Code 的 hook 設定也可能互相覆蓋。建議只安裝其中一個。這是上游的設計，為了降低與上游的差異，本分支未修改。
- **`asar: false`**：沿用上游設定，安裝目錄中的程式碼是明文。這不是新的風險。
