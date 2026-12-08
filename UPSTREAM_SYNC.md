# 上游同步說明（UPSTREAM_SYNC）

本分支追蹤 `upstream` = https://github.com/goprocker/Islet 的 `main`。為了方便合併，改動盡量集中在新檔案，既有檔案只做最小修改。

## 遠端設定

```powershell
git remote -v
# origin    https://github.com/Cheng-Ching-Wu/Islet-zh-TW.git
# upstream  https://github.com/goprocker/Islet.git
# 若還沒有 upstream：
git remote add upstream https://github.com/goprocker/Islet.git
```

## 同步步驟

```powershell
git fetch upstream
git switch main
git merge upstream/main          # 保留雙方歷史，不要 rebase 已推送的提交
npm ci
npm run lint                     # 語法＋i18n 檢查：新的上游文字會出現在報告中
npm test
```

合併後依照 i18n 檢查的報告處理：

1. **「Keys used in the source but missing from en.json」**：上游新增了已包 `tr()` 的文字。這種情況很少見，因為上游不使用 `tr()`。
2. **「Suspected untranslated English text」**：上游新增了英文介面文字。請把它包成 `tr("...")`，執行 `node scripts/i18n-check.js --write`，再到 `src/locales/zh-TW.json` 補上翻譯。如果確認不是介面文字（例如處理程序名稱），執行 `--write-ignore`。
3. 新的 HTML 靜態文字會被自動擷取，只需要補 zh-TW 翻譯即可。
4. 執行 `npm run i18n:check`，確認 100% 並通過。

**尚未翻譯的新文字不會讓程式壞掉**，只會先顯示英文。所以也可以先合併、發行，之後再補翻譯。

## 容易衝突的檔案

| 檔案 | 本分支的改動 | 解衝突原則 |
| --- | --- | --- |
| `package.json` | `name`、`build.appId`、`productName`、`publish`、`win.target`、`nsis.*`、`portable`、`electronLanguages`、scripts | 保留本分支的識別、發行設定與 scripts；接受上游的 `version`、相依套件和其他欄位 |
| `package-lock.json` | 只改了根套件的 `name` | 接受上游版本後，把 `name` 改回 `islet-zh-tw`，或執行 `npm install --package-lock-only` |
| `build/installer.nsh` | 防火牆規則名稱改為 `Islet-zh-TW Phone drop` | 保留新名稱 |
| `.github/workflows/ci.yml`、`release.yml` | 每個 job 都加上 `if: github.repository == 'goprocker/Islet'` | 保留這行，讓上游流程只在上游執行；本分支使用 `zh-tw-ci.yml`／`zh-tw-release.yml` |
| `src/main.js`、`renderer/notch.js`、`settings/settings.js` | 文字改為 `tr(...)`，並新增語言切換處理 | 上游改了某行文字時，採用上游的新英文，再包回 `tr()` |
| `src/lyrics.js` | User-Agent 指向本分支 | 保留 |
| `test/*.test.js` | vm 沙箱注入 `tr`（附 `zh-TW fork` 註解） | 保留注入那一行 |

可以用 `git grep -n "zh-TW fork"` 快速找出本分支加註的位置。

## 版本號與發行

- 版本號必須**大於本分支已發行的所有版本**，否則已安裝的使用者收不到自動更新。
  - 只有本分支自己的修改時，把修訂號加一，例如 2.6.15 → 2.6.16。
  - 合併上游時，採用上游的版本號；若它不大於本分支最新版，就再把修訂號加一。
  - **不要用 `2.6.15-zh.1` 這類預發行版號**：在 semver 裡它比 `2.6.15` 還小，而且 electron-updater 預設會忽略預發行版。
- 發行方式：更新 `package.json` 的 `version` 並提交，然後推送 `vX.Y.Z` 標籤。`.github/workflows/zh-tw-release.yml` 會建置並發佈 `Islet-zh-TW-Setup-x64.exe`、`Islet-zh-TW-Portable-x64.exe`、`SHA256SUMS.txt`、`latest.yml` 和 `.blockmap`。
- 上游的 `scripts/site-version.js`、`landing/` 和 SignPath 簽章流程都只用於官方網站與官方發行，本分支不使用。

## 把翻譯回饋給上游（選擇性）

`src/i18n.js` 與語系檔是獨立模組。若上游有意支援多語系，可以把它們連同 `tr()` 包裝提成 PR。這樣本分支與上游的差異就只剩識別與發行設定。
