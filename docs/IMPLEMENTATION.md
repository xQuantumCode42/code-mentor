# V0.1 實作計畫與設計審閱

日期：2026-11-26。依 PRD、ARCHITECTURE、ROADMAP 與「開始實作第一版」授權進行。

這一版交付可安裝的 Windows VS Code Desktop 開發預覽版，從階段 0／1 開始，沿用既有設計，不實作 V2。完整 V1 仍以 A01–A22 全部驗收為門檻。

## 實作決策

- npm workspaces、TypeScript 5.9、Node >=22 開發工具、VS Code >=1.105；由實作者選定，非先前已定案。
- Node 內建測試器與 Fake Adapter 測競態；esbuild 打包 Extension；sql.js WASM 驗證 SQLite，避免原生 ABI 安裝負擔。
- VS Code API 只留在 apps/vscode-extension；核心契約、Tutor、Context、Adapter、Storage 分離。
- 本機 Codex 0.171.0-alpha.13.2 的 schema 是映射基準。獨立 CODEX_HOME，使用官方登入，不複製 Token、不讀現有認證檔。
- 使用 experimental environments=[] 禁用 execution environment；關閉 shell、apps、plugins、web search 等工具。若能力無法驗證，不宣稱安全可用。
- 初版 Context 僅分析目前授權的編輯器選取內容，以本機索引／hash 快照呈現；不假裝已理解整個 Repository。不做背景模型語意分析，因此背景模型呼叫為零。
- Concept 完整緩衝後做保守內容檢查才顯示；偵測不是完整語意安全證明。Scaffold 核心 TODO 仍需實際教學品質評測。
- 第一個切片只顯示／複製回答，不建立自動寫入工具；受控 PatchService 延後至完整 MVP。

## 實作順序

1. 建立工具鏈與契約；先寫三模式／舊串流／隱私排除測試，再實作。
2. 建立 App Server JSON-lines transport、取消、逾時、官方登入、隔離設定；Fake transport 契約測試與無模型 Spike。
3. 實作本機 Context 索引、buffer 版本及過期標記；測無變更、分析中更新、失敗保留。
4. SQLite 任務儲存、工作區隔離與中斷恢復；原始 Context 不寫入資料庫。
5. Extension 面板、模式、任務、選取來源、權限告知、登入、傳送與取消；限制 Webview 訊息及 CSP。
6. build／test／VSIX 打包；依 A01–A22 記錄證據、未完成與限制。

## 審閱重點

不同模式延遲事件不得更新目前回答；buffer 與符號連結不可繞過排除；Provider 錯誤不進日誌／Webview；關閉面板與換任務須取消工作；沒有登入或協定不相容不可降級到付費 API。持久化僅在明示本機歷程範圍後進行，清除歷程同時清除記憶體。

原設計的 Direct API／多 Harness 與預先產生三種答案不符合此階段優先順序；沿用 App Server + Fake Adapter 可用最少真實呼叫驗證邊界。
