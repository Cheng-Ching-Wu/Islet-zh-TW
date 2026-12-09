# Islet 繁體中文（台灣）版

這是 [Islet](https://github.com/goprocker/Islet) 的繁體中文（台灣）在地化分支。Islet 是一款 Windows 10/11 的「動態島」風格懸浮工具列，以 Electron 製作。

本分支只做在地化與獨立發行所需的最小改動。功能、介面、動畫與效能都與上游相同。原作者與 MIT 授權完整保留，詳見 [LICENSE](LICENSE)。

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

- **`Islet-zh-TW-Setup-x64.exe`**：安裝版。採用全機安裝，安裝程式需要系統管理員權限，因為要寫入 Program Files 並新增手機傳檔的防火牆規則。可在「設定 → 資訊 → 軟體更新」查看版本說明、下載新版，再選擇重新啟動並安裝。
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
