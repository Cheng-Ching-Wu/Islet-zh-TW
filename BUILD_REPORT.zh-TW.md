# 測試與建置報告

- 日期：2026-12-08
- 環境：Windows 11 Home x64（10.0.26300）、Node.js 22.23.1、npm 10.9.8、Electron 45.5.0、electron-builder 26.18.0
- 基礎版本：上游 Islet 2.6.15（commit `5d4516b`）

標示「尚未驗證」的項目代表沒有實際執行或觀察，**不代表已通過**。

## 1. 自動檢查

| 項目 | 指令 | 結果 |
| --- | --- | --- |
| 單元測試 | `npm test` | **通過**：488 個測試，488 pass，0 fail |
| 語法檢查 | `npm run lint`（對 135 個 JS 檔執行 `node --check`） | **通過** |
| 語系檔驗證 | `npm run lint`（JSON 格式、值皆為字串） | **通過** |
| i18n 檢查 | `npm run i18n:check` | **通過**：659 個 key，zh-TW 翻譯 659 個（100.0%），佔位符全數一致，沒有應避免的用語 |
| 打包檢查 | `node scripts/check-build-files.js` | **通過** |
| 型別檢查 | — | **不適用**：專案是純 JavaScript，沒有 TypeScript 或 JSDoc 型別設定 |

本機執行測試時，需要把 `TEMP`／`TMP` 指向 `%LOCALAPPDATA%\islet-test-tmp`。原因是這台電腦 `%TEMP%` 的上層資料夾有一個宣告 `"type":"module"` 的 `package.json`，會干擾測試建立的暫存 `.js` 檔。這是本機環境的問題，與專案無關；CI 的乾淨環境不受影響。

修改前的基準：上游原始碼在同樣環境下，`npm test` 全數通過，NSIS 建置成功。

## 2. 執行期檢查

| 項目 | 方法 | 結果 |
| --- | --- | --- |
| CSP 允許載入 `../src/i18n.js` | 以 `show:false` 的隱藏 Electron 視窗載入三個頁面 | **通過**：沒有 CSP 違規，`window.I18N` 存在 |
| 靜態 HTML 翻譯 | 同上，呼叫 `translateDom` | **通過**：`<html lang="zh-Hant-TW">`；dock 顯示「首頁、手機傳檔、連結、世界時鐘、剪貼簿」；設定頁標題「Islet 設定」；歡迎頁標題「歡迎使用 Islet」 |
| 完整應用程式啟動（含 preload、IPC） | — | **尚未驗證** |
| 即時切換語言（設定、系統匣） | — | **尚未驗證** |
| 系統匣選單的中文顯示 | — | **尚未驗證** |
| 中文字型、文字截斷或溢出、高 DPI 縮放 | — | **尚未驗證** |
| 手機傳檔網頁的中文顯示 | — | **尚未驗證** |

## 3. Windows x64 建置

指令：`npx electron-builder --win nsis portable --x64 --publish never`，然後 `node scripts/checksums.js dist`。結果：**成功**（exit 0）。

| 檔案 | 大小（位元組） | SHA-256 |
| --- | --- | --- |
| `dist\Islet-zh-TW-Setup-x64.exe` | 117,937,918 | `17ad1401dfd7a0963bd1134faa5940520e773dcc7518d0606b8c37eaa286f57f` |
| `dist\Islet-zh-TW-Portable-x64.exe` | 107,314,320 | `b1e271e94d59b091d898443c0b60cd8f6a1009ac6c891824f97e0219e4a95cde` |
| `dist\Islet-zh-TW-Setup-x64.exe.blockmap` | — | `8ac8fc02ac60aeaa7507883235cbcc2ab748d66e51cdf6c058abc88ffc665353` |
| `dist\latest.yml` | — | `842035fe3276c015fb2fec3fde9437d37a1f959a1a8bbcd4e8110b5766e6a145` |
| `dist\SHA256SUMS.txt` | — | 上列四個檔案的雜湊值 |

建置產物檢查：

- `resources\app-update.yml`：`owner: Cheng-Ching-Wu`、`repo: Islet-zh-TW`、`updaterCacheDirName: islet-zh-tw-updater`。自動更新只會讀取本分支的 Releases。
- `latest.yml` 指向 `Islet-zh-TW-Setup-x64.exe`。
- `locales\` 只包含 `en-US.pak` 和 `zh-TW.pak`。
- `resources\app\src\locales\` 包含 `en.json` 和 `zh-TW.json`。
- 程式碼簽章：建置紀錄顯示「no code signing certificate configured, signing is skipped」。**所有檔案都未簽章。**
- 重新建置會產生新的雜湊值。發行時請以 Release 附帶的 `SHA256SUMS.txt` 為準。

| 安裝相關項目 | 結果 |
| --- | --- |
| 安裝、移除、升級 | **尚未驗證** |
| 防火牆規則新增與移除 | **尚未驗證** |
| 安裝程式中文介面 | **尚未驗證** |
| 與官方版並存安裝 | **尚未驗證** |
| 免安裝版啟動 | **尚未驗證** |
| 自動更新實際下載 | **尚未驗證**（本分支還沒有 Release） |

## 4. GitHub Actions

`zh-tw-ci.yml` 與 `zh-tw-release.yml` 已撰寫完成，但還沒有推送，也還沒有在 GitHub 上執行：**尚未驗證**。
