# Islet 繁體中文（台灣）版

這是 [Islet](https://github.com/goprocker/Islet) 的繁體中文（台灣）在地化分支。Islet 是一款 Windows 10/11 的「動態島」風格懸浮工具列，以 Electron 製作。

本分支一開始只做在地化與獨立發行，之後陸續加了上游沒有的功能，例如桌面便利貼、待辦事項、多裝置同步和 AI 用量，完整清單見下方「本分支新增的功能」。上游原有的功能都保留，也會定期合併上游的更新。原作者與 MIT 授權完整保留，詳見 [LICENSE](LICENSE)。

## 本分支新增的功能

各項的細節與版本見 [CHANGELOG.md](CHANGELOG.md)。

| 功能 | 說明 |
| --- | --- |
| 繁體中文介面 | 預設語言為繁體中文（台灣），可隨時切換為 English，不需要重新啟動。 |
| 桌面便利貼 | 多張便利貼，有 6 種顏色。支援 Markdown（包括表格），邊打邊排版。可以加 #標籤、搜尋，拖曳時會對齊其他便利貼。懸浮島的便利貼面板以三欄列出全部便利貼，可以拖曳排序，按右鍵可以刪除。 |
| 待辦事項 | Dock 裡的「待辦」工具，功能如下：<br>- 子項目：按「＋」原地新增，可以拖曳排序。<br>- 期限：日期加上選填的時間。快速新增時，可以直接寫「明天 下午3點」「下週五」。<br>- 編輯與完成：雙擊直接編輯，完成時會記錄時間。<br>- 分頁：未完成和已完成分開，已完成依日期分組。<br>- 刪除後可以復原。 |
| 「今天」總覽 | Dock 裡的「今天」工具，也可以放在主畫面的一欄。一次看到今天到期和逾期的待辦（可以直接勾選完成）、今天的下一個行程，以及專注時間和正在跑的計時器。 |
| 待辦期限提醒 | 期限快到時在懸浮島跳出通知。提前幾分鐘、只有日期時當天幾點提醒，都可以在「設定 → 通知」調整。通知上可以直接按「完成」或「延後 10 分鐘」。 |
| 降雨提醒、滾輪計時 | 下雨或下雪前一小時，懸浮島會先提醒（需設定天氣城市）。在主畫面的時鐘上滾動滾輪就能設定計時器，停下來就開始倒數。 |
| 多裝置同步 | 在每台電腦選同一個雲端硬碟資料夾（Google 雲端硬碟、OneDrive、Dropbox），便利貼和待辦就會同步。兩邊都改過時逐欄位合併。Islet 不連任何伺服器。 |
| AI 用量 | Claude、Codex、GitHub Copilot 和 Gemini 的方案用量。Claude 和 Codex 的用量超過 80%、95% 時會通知。AI 活動也會顯示 Codex 與 Gemini CLI 的工作階段。 |
| 軟體更新頁 | 「設定 → 系統 → 軟體更新」可以看版本說明、下載新版並核對檔案，再重新啟動安裝。 |
| 行事曆與主畫面 | 可以訂閱多個 ICS 行事曆。展開後的主畫面三欄，每一欄都可以換成其他工具或隱藏。 |
| iPhone 頁籤 | dock 上原本「手機傳檔」的位置改成「iPhone」：直接透過藍牙顯示已配對 iPhone 的通知，以及它正在播放的內容（標題、歌手、進度），可以播放／暫停、上一首、下一首、調音量。手機不用裝 app，也不需要「手機連結」。按「連接」才會啟用。「手機傳檔」仍可從搜尋打開。 |
| 開發：Git 分支圖 | 「開發」工具的 Git 分頁改成像 VS Code 的 Git Graph：從本機加入專案（不需要有 AI 代理在跑），看所有分支的提交線圖、分支和標籤。點提交可以看完整訊息和變更的檔案，再點檔案可以直接看 diff。可以搜尋提交、只看某條分支，專案有新的提交或切換分支時會自動更新。代理正在工作的專案會自動列在最上面。目前是唯讀。 |
| 充電外框動畫 | 「設定 → 外觀 → 充電時的綠色外框」可以選綠色光暈、電子串流（一顆電子沿著外框一直繞）或關閉。 |
| 其他 | 可以指定要控制的音樂播放器。清單類面板（待辦、剪貼簿、便利貼、連結、檔案架）打開時撐到螢幕一半高，開發工具撐到整個螢幕高。修正了上游取色器完全沒反應的問題。在輸入框打字時，懸浮島不會自己收起。 |

## 與官方版的差異

| 項目 | 官方版 Islet | Islet-zh-TW |
| --- | --- | --- |
| 介面語言 | 英文 | 繁體中文（台灣）為預設，可切換為 English |
| 應用程式 ID | `com.gopin.islet` | `io.github.cheng-ching-wu.islet-zh-tw` |
| 產品名稱、安裝資料夾 | `Islet`（`C:\Program Files\Islet`） | `Islet-zh-TW`（`C:\Program Files\Islet-zh-TW`） |
| 設定與資料 | `%APPDATA%\Islet` | `%APPDATA%\Islet-zh-TW` |
| 自動更新來源 | goprocker/Islet 的 GitHub Releases | Cheng-Ching-Wu/Islet-zh-TW 的 GitHub Releases |
| 防火牆規則（手機傳檔） | `Islet Phone drop` | `Islet-zh-TW Phone drop` |
| 發行檔 | `Islet-Setup-x.y.z.exe` | `Islet-zh-TW-Setup-x64.exe`、`Islet-zh-TW-Portable-x64.exe`、`SHA256SUMS.txt` |

官方版的自動更新不會覆蓋本版本，本版本也不會覆蓋官方版。

## 下載與安裝

請從本 repo 的 [Releases](https://github.com/Cheng-Ching-Wu/Islet-zh-TW/releases) 下載：

- **`Islet-zh-TW-Setup-x64.exe`**：安裝版。採用全機安裝，安裝程式需要系統管理員權限，因為要寫入 Program Files 並新增手機傳檔的防火牆規則。可在「設定 → 系統 → 軟體更新」查看版本說明、下載新版，再選擇重新啟動並安裝。
- **`Islet-zh-TW-Portable-x64.exe`**：免安裝版。可直接執行，透過同一設定頁檢查更新，再從瀏覽器下載新版。若使用手機傳檔，Windows 防火牆可能會詢問是否允許連線。
- **`SHA256SUMS.txt`**：檔案雜湊值。可在 PowerShell 用 `Get-FileHash .\Islet-zh-TW-Setup-x64.exe -Algorithm SHA256` 核對。

> 發布頁會標示安裝檔和免安裝版的簽章狀態。未簽章的版本首次執行時，Windows SmartScreen 可能顯示「Windows 已保護您的電腦」。發布頁隨附 `SHA256SUMS.txt`，可用來核對檔案。

## 切換顯示語言

- **設定視窗**：開啟「設定」→「外觀」→「顯示語言」，選擇「繁體中文（台灣）」或「English」。
- **系統匣選單**：在系統匣圖示上按右鍵 →「顯示語言」。

切換會立即套用到懸浮島、設定視窗、歡迎畫面、系統匣選單與手機傳檔網頁，**不需要重新啟動**。只有一個例外：安裝程式的語言在安裝當下決定，與應用程式內的設定無關。

## 從原始碼執行與建置

```powershell
npm ci
npm start            # 執行
npm test             # 單元測試
npm run lint         # 語法檢查＋語系檔驗證＋i18n 檢查
npm run i18n:check   # 只跑 i18n 檢查（缺漏 key、未翻譯文字、佔位符、用語）
npm run dist         # 建置 dist\Islet-zh-TW-Setup-x64.exe 與 dist\Islet-zh-TW-Portable-x64.exe
npm run checksums    # 產生 dist\SHA256SUMS.txt
```

需要 Node.js 22 與 Windows x64。

## 相關文件

- [LOCALIZATION.md](LOCALIZATION.md)：i18n 架構、用語表、如何新增或修改翻譯
- [UPSTREAM_SYNC.md](UPSTREAM_SYNC.md)：如何同步上游更新
- [SECURITY_REVIEW.md](SECURITY_REVIEW.md)：網路請求、資料儲存與安全設定檢查
- [CHANGELOG.md](CHANGELOG.md)：本分支的變更紀錄
- [BUILD_REPORT.zh-TW.md](BUILD_REPORT.zh-TW.md)：測試與建置報告

上游的英文說明請見 [README.md](README.md)。使用手冊 `Islet-Guide.pdf` 目前仍是上游的英文版。

## 授權

MIT，與上游相同。原著作權屬於 Islet 原作者，在地化修改同樣以 MIT 授權釋出。
