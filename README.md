# CodeMentor

CodeMentor 是在 VS Code 中使用真實程式學習的工具，適合已有開發經驗、正在學習新語言或工程觀念的工程師。先用文字引導思考，需要時再增加協助。

- **構想**：原理、取捨與下一步，預設不提供實作程式碼。
- **框架**：必要型別、骨架與測試，核心練習保留 TODO。
- **解答**：完整參考實作與設計理由。

三種模式共用同一任務與歷史；切換模式立即在本機完成。先前較高揭露層級的回答會折疊保留。

## 安裝與開始

目前版本為 **0.1.0 開發預覽**，尚非完整 V1 MVP。安裝包位於 `artifacts/codementor-0.1.0.vsix`。

1. 在 VS Code 的 Extensions 選單執行 **Install from VSIX…**，選擇安裝包。
2. 開啟受信任的本機專案，執行 **CodeMentor: 開啟學習工作台**。
3. 在編輯器選取小段程式，用右鍵 **CodeMentor: 使用選取內容學習**，或點工作台的 **加入目前選取**。讀取目前 buffer，不要求先儲存。
4. 展開 **連線與本機資料**，點 **登入／檢查狀態**，閱讀資料範圍與實驗限制；使用官方 ChatGPT 登入，完成後再點一次檢查狀態。
5. 輸入學習目標或卡點，從構想模式開始。沒有素材也可以提問。

僅支援已核對 schema 的 **Codex 0.171.0-alpha.13.2**。預設尋找 OpenAI VS Code Extension 內建的 Codex，找不到時使用 PATH；可在使用者設定 `codementor.codexPath` 指定相容的執行檔。版本不符會拒絕連線，不自動安裝、降級或改用付費 API。模型可用性及訂閱額度由帳戶決定。

## 這一版的範圍

- 選取素材附相對路徑、範圍、hash、buffer version 與本機 Snapshot；變更後標示過期，送出前重新擷取。
- 定時檢查預設 60 秒，可設定 15–3600 秒，也可暫停或手動檢查。**只是本機新鮮度檢查，不是模型語意分析**，不掃描整庫。
- 接收 Provider 串流並支援取消；此版先緩衝完整回答、做內容檢查後才顯示，不提供逐字串流 UI。構想模式的偵測採保守規則，存在誤判與漏判，尚未完成完整教學評測。
- Agent 連線要求空 execution environments、唯讀及關閉工具；不向 Provider 提供專案的絕對路徑。意外工具事件會中止連線。真實工具／程序／網路對抗性驗收仍未完成，連線以實驗功能呈現。
- 不寫入專案；框架與解答由使用者閱讀、選取複製及自行編輯。安全差異預覽／確認套用尚未實作。
- 本機 SQLite 歷程需另行啟用，可恢復目前任務並清除。此版只保存每 Workspace 的目前任務，**新任務會取代目前任務的持久化內容**，尚無多任務管理與學習步驟追蹤。

## 資料與隱私

問題、有限歷史與明確選取的素材會送往 OpenAI，用於 Tutor 回答；歷史最多 12 則、合計 24,000 字元，素材最多 16,000 字元，問題最多 8,000 字元。這些是開發預覽的保守上限，不代表 Token 或真實訂閱用量。

使用獨立 Codex profile，由 App Server 處理官方登入；不擷取其他產品的登入 Token，也不把憑證存進 Webview 或 SQLite。對話中的程式碼可能進入選擇啟用的本機歷程；原始素材 buffer 不另行寫入資料庫。本機資料未加密。

預設排除常見秘密檔案、憑證目錄與套件／輸出目錄，並檢查常見秘密樣式；這無法辨識所有敏感資料。可用 `codementor.excludedPaths` 加入工作區相對檔案或目錄前綴（不是 glob）。更新排除規則會清除此工作台的素材、任務歷史與本機對話快取，已傳送的資料無法由此收回。

資料放在 VS Code 為 Extension 配置的 global storage，按 Workspace 雜湊隔離。**清除本機歷程**會清除任務與對話資料，不會登出官方 Provider；不承諾作業系統層級的鑑識安全抹除。

為避免兩個視窗互相覆寫，相同資料庫只允許一個擁有者。若 VS Code 異常中止留下 `learning.sqlite.lock`，儲存會明確停用；先關閉所有 CodeMentor 工作台，確認沒有使用該資料庫後，才可在 Extension global storage 的對應 Workspace 目錄移除這個 **lock 檔案**並重新開啟。不要刪除 SQLite 資料檔。

## 開發

需要 Node.js >=22、npm >=11 與 Windows VS Code Desktop。此機的系統 Node 16 不適用；本次驗證使用下載到 `.spike/` 的官方 Node 22.21.1 可攜執行檔，沒有修改系統 PATH。

一般環境：

```powershell
npm ci --ignore-scripts
npm test
npm run check
npm run build
npm run package
```

若系統仍是 Node 16，且專案已有 `.spike/node.exe`，可使用 `powershell -ExecutionPolicy Bypass -File scripts/dev.ps1 test`，也支援 install、check、build、package、spike。沒有此可攜檔時請先安裝 Node >=22；腳本不會自動下載。

建置後按 F5，啟動 Extension Development Host。Spike 須以環境變數 `CODEMENTOR_CODEX_PATH` 指向相容執行檔，再執行 `npm run spike`；它只做初始化與帳戶狀態查詢，不登入、不呼叫模型。

在受限沙箱中，esbuild 可能因無法讀取父目錄的套件解析資訊而失敗；本次在允許該讀取的環境完成建置。正常本機開發無此額外流程。

模組分工與產品方向見 [設計架構](docs/ARCHITECTURE.md)。實作取捨見 [實作計畫](docs/IMPLEMENTATION.md)，驗證證據與未完成項目見 [驗收紀錄](docs/ACCEPTANCE-0.1.0.md)。
