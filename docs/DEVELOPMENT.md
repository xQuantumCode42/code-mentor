# 開發與建置

本文件供從原始碼建置、測試或排查本機問題時使用。產品用途與操作流程見 [README](../README.md)，實際驗證結果見 [0.1.0 驗收紀錄](ACCEPTANCE-0.1.0.md)。

## 開發環境

- Node.js >=22。
- npm >=11；專案指定 npm 11.20.0。
- Windows VS Code Desktop。Extension 最低版本為 1.105.0。
- 真實連線需 Codex 0.171.0-alpha.13.2 與官方 ChatGPT 登入。

## 建置與打包

在專案根目錄執行：

```powershell
npm ci --ignore-scripts
npm test
npm run check
npm run build
npm run package
```

安裝包輸出至 `artifacts/codementor-0.1.0.vsix`。產物與本機資料由 `.gitignore` 排除，從 Git 取得原始碼時不會自動附帶安裝包。

建置後可按 F5，使用專案的啟動設定開啟 Extension Development Host。以合成資料執行的 Host 冒煙測試入口為 `npm run test:host`；必要時可用環境變數 `CODEMENTOR_VSCODE_PATH` 指定 VS Code 執行檔。

## PowerShell 輔助腳本

`scripts/dev.ps1` 支援 install、test、check、build、package 與 spike：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/dev.ps1 test
```

腳本優先使用專案內已有的 `.spike/node.exe`，否則使用 PATH 中的 Node。它會檢查 Node 主版本，不會自動下載執行環境；本機暫存檔不屬於原始碼的一部分。

在限制父目錄讀取的沙箱中，esbuild 可能因套件解析所需的讀取被拒而失敗。應確認建置環境的讀取權限，不應因此放寬產品執行時的權限。

## App Server Spike

以環境變數 `CODEMENTOR_CODEX_PATH` 指定相容的 Codex 執行檔，再執行：

```powershell
npm run spike
```

Spike 使用獨立空 profile，只進行初始化與帳戶狀態查詢，不啟動登入或呼叫模型。真實登入、串流及權限驗證需另行執行並記錄，不能以 Fake Provider 測試取代。

## 輸入限制與本機資料

目前問題上限為 8,000 字元，選取素材上限為 16,000 字元；送給模型的歷史最多 12 則、合計 24,000 字元。這些是字元預算，不是 Token 計量或真實訂閱用量。

原始選取 buffer 不單獨寫入 SQLite；選擇啟用的對話歷程仍可能包含程式碼。資料存於 VS Code 配置給 Extension 的 global storage，依 Workspace 雜湊隔離，未加密。清除歷程不承諾作業系統層級的鑑識安全抹除。

`codementor.excludedPaths` 使用工作區相對檔案或目錄前綴，不是 glob。變更排除規則會清除目前工作台的素材與任務歷史。

## 歷程鎖定處理

同一資料庫只允許一個工作台擁有者，以避免不同視窗互相覆寫。VS Code 異常中止可能留下 `learning.sqlite.lock`，此時歷程儲存會停用。

先關閉所有使用該資料庫的 CodeMentor 工作台，確認沒有其他擁有者後，再至 Extension global storage 的對應 Workspace 目錄移除 **`learning.sqlite.lock` 檔案**，然後重新開啟工作台。不要刪除 SQLite 資料檔，也不要在仍有工作台使用資料庫時移除鎖定。

## 設計與驗收

- [產品需求](PRD.md)：產品方向與三模式邊界。
- [系統架構](ARCHITECTURE.md)：模組與權限責任。
- [實作計畫](IMPLEMENTATION.md)：開發預覽的實作取捨。
- [路線圖](ROADMAP.md)：A01–A22 的完整 V1 驗收條件。
- [驗收紀錄](ACCEPTANCE-0.1.0.md)：已執行的檢查、結果與未完成項目。
