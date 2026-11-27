# 0.1.0 開發預覽驗收紀錄

日期：2026-11-26。此文件記錄實際執行結果，並非完整 V1 通過聲明。未使用真實帳戶登入或執行真實模型回合。

## 工具與協定

- 開發 Node：官方可攜版 22.21.1；系統 Node 16 未變更。
- VS Code CLI：1.147.0；Extension 最低版本設定 1.105.0。
- Codex：0.171.0-alpha.13.2。已用該執行檔匯出 stable／experimental JSON schema；暫存於忽略的 `.spike/`。
- 映射：initialize／initialized、account/read、account/login/start（ChatGPT）、thread/start、turn/start、turn/interrupt、thread/unsubscribe；串流事件為 item/agentMessage/delta 與 turn/completed。私有核心型別不依賴這些協定識別字。
- 實驗欄位 environments=[] 由本機 schema 註解確認其停用 environment access 的意義；這不等於已完成 OS 權限對抗性測試。
- 參考官方文件：[App Server](https://learn.chatgpt.com/docs/app-server)、[認證](https://learn.chatgpt.com/docs/auth)。實際欄位以本機匯出版本為準。

## 自動化測試

命令：`powershell -ExecutionPolicy Bypass -File scripts/dev.ps1 test`。

目前 24 個測試通過，涵蓋 Tutor 模式與晚到事件、Concept 攔截、Scaffold TODO、歷史輸入上限、敏感資料與 junction 邊界、本機不可變快照、SQLite 恢復／隔離／清除／單一擁有者、JSON-lines 事件與逾時、取消映射及意外工具事件中止。Fake Provider 測試使用合成資料，未呼叫外部模型。

乾淨依賴安裝以 npm 11.20.0 的 lockfile 通過；先前混用 npm 8 的不完整 lockfile 已修復。

曾發現並修復 Windows 子程序退出前刪除測試目錄的競態、Adapter 初始化失敗後無法重試、SQLite 多視窗覆寫與刪除後頁面殘留文字問題。已加入回歸測試。

## 型別與建置

`check` 通過；Extension esbuild bundle 已建置，sql.js JS／WASM 一起打包，無原生 SQLite ABI 依賴。受限沙箱的父目錄讀取曾使 esbuild 失敗；允許該讀取後建置成功。這是建置環境限制，不當作產品權限驗證。

## 真實 App Server Spike

在獨立空 profile 中，實際 initialize 與 account/read 通過，認證狀態為 none，模型呼叫數為 0。沒有讀取既有產品的認證檔、沒有啟動登入、沒有傳送 Repository 內容。

官方瀏覽器登入、真實回覆、quota、串流中斷與工具／程序／網路對抗性測試 **未執行**。無法據此宣稱訂閱教學已通過。

## 打包

已建立 `artifacts/codementor-0.1.0.vsix`，內容只包含 manifest、使用說明、Extension JS 與 SQLite JS／WASM；不包含原始碼、node_modules、測試資料、個人路徑或認證檔。SQLite WASM 約 644 KB 的封裝提示屬預期。

## Extension Host

已準備以獨立使用者資料目錄與合成 TypeScript 專案執行的冒煙測試，檢查啟用、命令、未儲存素材與不自動儲存。實際啟動受到本機 VS Code 安裝程式的 vscode-updating mutex 阻擋；尚無測試成功結果，不能視為 UI／安裝驗收通過。不干預現有安裝程式或使用者的視窗。

## A01–A22 對照

| ID | 本輪狀態 | 證據／剩餘工作 |
| --- | --- | --- |
| A01 | 部分 | initialize/account read 真實通過；登入與訂閱回覆未測 |
| A02 | 部分 | Fake 協定事件／取消／歷史測試通過；真實多輪未測，UI 回答採完整緩衝 |
| A03 | 部分 | 預設 Concept、緩衝與保守語法攔截有測試；完整誘導與揭露評測未完成 |
| A04 | 部分 | 缺 TODO 攔截通過；核心 TODO 的教學品質需人工與真實回覆評測 |
| A05 | 部分 | 無專案寫入入口；真實完整參考實作品質未測 |
| A06 | 部分 | 核心模式即時切換與歷史保留通過；完整 UI／Analyzer 場景未測 |
| A07 | 核心通過 | Fake 延遲 solution 切 concept，不更新答案或歷史；真實 UI 待測 |
| A08 | 部分 | 本機來源版本／hash 失效；尚無 artifact 快取與跨模式生成快取 |
| A09 | 未完成 | 只有本機來源檢查，沒有增量語意 Analyzer 或模型排程 |
| A10 | 部分 | UI 有本機檢查暫停／恢復／手動；完整語意排程未實作 |
| A11 | 部分 | 隱私模組測試 buffer 來源；Extension Host 的實際未儲存素材流程待測 |
| A12 | 部分 | 本機快照不可變；非同步 Analyzer 發布與競態未實作 |
| A13 | 未完成 | 沒有語意 Analyzer 排程，不宣稱已通過其併發與手動優先驗收 |
| A14 | 部分 | 不依賴 Git、刪除／更名清除目前素材；全庫依賴失效未實作 |
| A15 | 部分 | transport 逾時／退出、Adapter 重試、錯誤狀態有測試；真實 quota／退避未測 |
| A16 | 未實作 | 沒有 PatchService 或自動套用；使用者自行編輯 |
| A17 | 未驗收 | 隔離 profile、空 environments、關閉工具及請求拒絕有契約測試；實際副作用測試尚缺 |
| A18 | 部分 | 路徑／junction／buffer 秘密排除、Webview CSP；完整端到端外送檢查與攻擊語料未完成 |
| A19 | 部分 | 輸入／歷史／輸出有字元上限，背景模型呼叫為零；語意每小時預算與退避未實作 |
| A20 | 部分 | SQLite 任務恢復、Workspace 隔離與清除測試通過；多任務與完整學習進度未實作 |
| A21 | 部分 | Fake Adapter 與核心契約隔離已測；其他真實 Provider 未實作 |
| A22 | 部分 | UI 狀態與清理程式已接線；實際 Extension Host／UI 生命週期待驗證 |

## 限制與下一步

先解除 Extension Host 的外部啟動阻擋，驗證真實 UI 與未儲存內容，再由使用者透過官方流程登入，做少量受控 Tutor／取消／工具副作用整合驗證。之後完成語意 Context Engine、排程合併與預算、PatchService 衝突套用及完整學習狀態，才有資格驗收完整 V1。尚未簽章、公開發佈、建立 Git repository 或提交。
