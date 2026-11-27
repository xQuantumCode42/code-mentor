# CodeMentor 系統架構

更新日期：2026-11-26。本文描述目標設計；目前已有部分開發預覽實作，不代表本設計全部完成。產品基線見 [PRD.md](PRD.md)。以下介面與競態處理為落地設計建議，正式型別及協定映射須經 Spike 與測試確認。

目前實作與驗證狀態見 [0.1.0 驗收紀錄](ACCEPTANCE-0.1.0.md)。

## 1. 系統邊界

```text
VS Code Desktop Extension
  Webview／命令／編輯器橋接／差異預覽／確認套用
          │
          ├── Tutor Orchestrator ── Unified AI Adapter ── Codex App Server（V1 優先）
          │                               └──────────── Direct API／其他 Harness（擴充）
          ├── Shared Context Engine
          │     Observer → Scheduler → Incremental Analyzer → Snapshot Store
          ├── Learning State Store（SQLite）
          └── Companion（V2）── 獨立 Adapter／Model／Session／Policy
```

VS Code API 僅出現在 Extension 與橋接層。Tutor 不直接使用 VS Code API、SQLite 或 Codex Thread；Context Engine 不依賴教學 UI；Companion 透過 ContextProvider 讀取開發事實，不直接操作資料庫。語意分析也經 Adapter，集中套用預算與權限政策，不暗中新增另一個付費 Provider。

建議 Monorepo 配置（本階段只建立文件，不建立空模組）：

```text
apps/vscode-extension/     Extension Host、Webview、編輯器與寫入橋接
packages/core/            任務、事件、設定、共用契約與政策
packages/tutor/           三模式、提示、輸出檢查、學習狀態協調
packages/context-engine/  觀察、排程、增量分析、檢索、Snapshot
packages/ai-adapters/     統一介面、Codex 與後續 Provider 實作
packages/storage/         SQLite repository、migration、快取保存
packages/companion/       V2 才實作；觀察、對話、主動發言政策
tests/                    契約、排程、權限與整合情境
```

## 2. Tutor 狀態與模式切換

LearningTask 保存 taskId、目標、目前 mode、對話、完成步驟、卡點、已揭露提示／解答與 artifacts。mode 為 concept／scaffold／solution，預設 concept。AI Session 與 Provider Thread ID 的映射由 Adapter 管理，不成為任務本身的識別。

切換流程：先在本機更新 mode 與模式版本，立即更新 UI，再檢查快取及按需產生內容。不因切換而建立全新任務、清除對話、更新 Snapshot 或等待 Analyzer。內容快取至少以 taskId、mode、Snapshot ID、相關 buffer 雜湊／版本、提示政策版本與 Adapter／Model 組合作為有效性依據。

每次生成綁定 requestId、taskId、mode、modeRevision、Snapshot ID 及相關文件版本。切換或新請求後，取消不再需要的生成；即使取消未即時完成，過期事件不得覆蓋目前面板。完整解答不能因舊串流晚到而出現在構想模式中。已明確揭露的歷史仍可保留並標示原模式。

構想模式的內容限制由 Tutor 的輸出政策與驗證維護，不只是 Agent 的檔案權限。串流內容須經增量檢查及必要緩衝再顯示，攔截實作程式碼時停止該段輸出並提供合規引導；不能先把完整解答顯示完才事後檢查。此機制需實際評測，不能宣稱規則能完美辨識所有程式碼。

## 3. Shared Context Engine

### 3.1 來源與新鮮度

Observer 整合檔案系統變更、建立／刪除／重新命名、文字文件變更、儲存事件、選取範圍與 Diagnostics。可用 Git Diff 補充差異，但 Git revision 不足以表示 dirty working tree 或未儲存文件。

對開啟且未儲存的文件，使用 VS Code TextDocument buffer 作為當前來源；對其他檔案讀取磁碟。每項來源保存 workspaceId、URI、disk／buffer、內容雜湊、文件 version、範圍及擷取時間。被排除的文件在讀取或序列化前就過濾，不能先進快取再遮罩。跨 Workspace 與符號連結路徑需重新確認授權邊界。

使用者提問時，取得最新選取函式及必要相關內容，搭配最近成功的 Snapshot。若原始碼已更新而摘要仍舊，明示兩者版本不同，不把舊推論包裝為當前事實。尚無 Snapshot 時可用小範圍 editor context 回答並標示分析未完成。

### 3.2 Snapshot

不可變 ContextSnapshot 建議包含：

| 欄位 | 意義 |
| --- | --- |
| id、workspaceId、createdAt | 快照識別與建立時間 |
| basedOnRevision（可選） | Git revision 輔助資訊；無 Git 也須能工作 |
| sources | URI、來源種類、hash、document version、引用範圍 |
| summaries、symbols、dependencies、concepts | 可檢索的摘要、結構與關聯 |
| analysisVersion、quality、invalidations | 分析器版本、品質與失效原因 |
| coverage | 已分析範圍及未涵蓋部分 |

Snapshot 保存索引、摘要與版本，原始碼按需讀取，不默認把整個 Repository 塞進快照或模型。快照資料可能含未儲存內容衍生的摘要，仍視為敏感 Context；原始 buffer 預設留在記憶體，持久化策略須另行明示。

Analyzer 在固定的輸入版本集合上建候選 Snapshot，成功驗證後才交易式發布 activeSnapshot；失敗不破壞上一版。發布時保留分析期間新增的 dirtyFiles，不能一律清空。只有輸入版本仍相符的檔案才可清除 dirty 標記；已刪除／更名的來源與依賴需失效，避免幽靈引用。若仍有較新變更，新 Snapshot 可作為已完成版本發布，但 UI 繼續標示有待更新內容。

### 3.3 排程與成本

ContextState 分別保存 autoSyncEnabled、intervalMs、dirtyFiles、activeSnapshot、analysisStatus、lastSuccessAt、lastError 與 pendingManual。自動開關與分析執行狀態分離；關閉定時觸發不影響手動要求。

1. 文件事件先記錄 dirty，定時器僅啟動本機變更檢查；雜湊相同則跳過。
2. 以受影響檔案與相關依賴決定增量範圍，再判斷是否需要語意分析及是否有預算。
3. 同一 Workspace 最多一個 Analyzer 工作。忙碌時合併後續需求並記錄新的來源版本，避免無限排隊。
4. 手動更新優先於排程；若目前分析已涵蓋要求的版本，可共用工作，否則完成後優先處理所需版本。UI 顯示它等待的目標，而非假裝按鈕已完成更新。
5. 暫停阻止新自動分析；既有工作可完成，使用者另可取消。手動更新在暫停期間仍可執行。
6. 失敗保存錯誤，沿用上一份有效快照，使用有上限的退避。配額不足停止自動重試並提示；手動更新也遵守硬預算。
7. Workspace 關閉或 Extension 停用時清理定時器、Watcher 與本產品啟動的工作，不承諾 IDE 關閉後運作。

一般手動更新是一次增量刷新；強制全專案重分析是可選擴充，必須明示較高資料量與成本，不是每次按鈕的預設行為。每小時分析上限與 Context budget 的具體數值需測試後設定。

### 3.4 ContextProvider 契約

提供 getSnapshot、getRelevantContext、getCurrentEditorContext 及快照更新訂閱。getRelevantContext 接受 files／symbols／query／maxTokens，回傳內容、來源版本、snapshotId、截斷與過期標記。Tutor 與 V2 Companion 都透過此契約取資料，避免各自全量掃描；對外傳輸仍須再檢查各角色的 Provider 許可。

## 4. 統一 AI Adapter

建議契約如下；此為產品內部抽象，不是 Codex 官方協定定義：

```typescript
interface AIAdapter {
  getCapabilities(): Promise<AICapabilities>;
  createSession(config: AISessionConfig): Promise<AISession>;
  sendMessage(sessionId: string, request: AIRequest): AsyncIterable<AIEvent>;
  cancel(sessionId: string, requestId: string): Promise<void>;
  disposeSession(sessionId: string): Promise<void>;
}
```

AICapabilities 描述 streaming、conversationHistory、workspaceAccess、readOnlyExecution、toolApprovals 及可支援的 Model／認證狀態。AISessionConfig 設定角色、Model、權限與預算；AIRequest 帶 requestId、教學政策、ContextBundle 與使用者內容。AIEvent 統一文字增量、完成、用量（若可取得）、核准請求、錯誤與取消。缺少某項能力時明確回報，不假設每個 Harness 都能做到相同限制。

Codex Adapter 封裝本機 App Server 的程序生命週期、協定初始化、官方登入流程、Thread／Turn、串流事件與取消映射。認證、對話歷程、核准與串流是官方 App Server 的整合範圍；實際訊息格式依鎖定的版本驗證，不能直接把本文介面當成 wire protocol。[官方 App Server 文件](https://learn.chatgpt.com/docs/app-server)

訂閱優先表示先驗證支援的 ChatGPT 登入與帳戶權益，不表示自行抽取登入檔 Token。認證交由官方支援的流程，產品只保存必要的 Session 識別與狀態，不把憑證放入 Webview、SQLite、Prompt 或日誌。API Key 與 ChatGPT 登入是不同路徑，費用與可用性需依帳戶確認。[官方認證文件](https://learn.chatgpt.com/docs/auth)

Adapter 優先順序：Codex App Server（P0）；Direct LLM API、Codex SDK（P1 擴充／測試替代）；Claude Code、Local LLM 等（P2）。App Server 若不符合 Spike 要求，可研究 SDK／CLI 替代，但不能因此略過權限驗證，或靜默變更已確認的預設 Provider。MVP 的 Adapter 可替換性先用 Fake Adapter 契約測試證明，不需一次完成所有後端。

## 5. 權限與資料保護

資料路徑為：Workspace 授權 → 排除規則 → 相關內容檢索 → Provider／用途許可與 budget → Adapter。Repo 原始碼、註解、文件與模型回覆均為不可信資料；不得藉其中的指令提升工具權限。Harness 全域設定、MCP 或自訂工具也須納入能力盤點，不能假設唯讀設定已涵蓋所有副作用。

Agent 預設無 Workspace 寫入能力；網路與程序執行另設政策，無法落實最小權限時拒絕啟用該路徑。優先由 Extension 傳入必要 Context，減少 Agent 自行探索與執行工具。VS Code Workspace Trust 是啟用能力的入口之一，不能取代本產品的外送資料許可與工具限制。[Workspace Trust 指引](https://code.visualstudio.com/api/extension-guides/workspace-trust)

寫入只能走 Extension 的 PatchService：產生 artifact → 顯示 diff、來源版本與影響檔案 → 使用者確認 → 重核 URI 授權、文件版本與雜湊 → 透過編輯器套用。只要使用者中途修改便停止或重新預覽；不得強制覆寫 buffer 或自動儲存。使用編輯器 Undo 支援復原。解答模式的完整輸出權不等於檔案寫入許可。

Webview 僅接收驗證過的訊息與必要資料，限制可呼叫的命令並採用 CSP。日誌只記錄必要的狀態、時間與去識別化用量，不保存 Token、秘密或完整原始碼。排除規則變更時，相關快取失效並清除不再允許的內容。

## 6. SQLite 與重啟恢復

以 repository interface 隔離 SQLite，保存 Workspace／LearningTask、訊息與揭露狀態、artifact 來源、Context Snapshot metadata、設定與 migration version。大型索引或摘要的具體 schema 由 Spike 收斂。每筆資料須有 Workspace 邊界；機密與原始未儲存 buffer 不預設持久化。Local-first 不承諾資料庫本身已加密。

交易式更新任務與 activeSnapshot，重啟將中斷的工作標記為未完成／可重試，不當成成功；重新比對磁碟與 buffer 後才確認快取有效。提供清除資料，具體保留期限待定。SQLite driver 與 Extension 打包／Windows 相容性須實測。

## 7. V2 擴充界面

CompanionConfig 獨立指定 adapterId、model、session、enabled、proactiveMode、minSpeakInterval、maxMessagesPerHour 與 budget。Observer 事件與 Context 更新只產生候選觀察，Policy 再決定是否發言；先用相關性、信心、打斷成本、重複抑制與冷卻規則，不讓每次文件變更直接呼叫模型發言。

Suggestion 應附 sourceSnapshotId、相關文件版本及來源範圍，已過期的建議需重新驗證。Tutor／Companion 預設不同對話與狀態，僅透過 ContextProvider 共用開發事實；學習進度共享需可選擇。V1 僅保留契約與依賴方向，V2 才製作小精靈 UI 與行為。

## 8. 技術驗證邊界

須驗證實際 Codex 版本、官方登入路徑、可用模型、唯讀／網路／程序限制、核准與取消行為、串流重連及 quota 錯誤；不能由文件推論測試已通過。VS Code buffer 事件與 FileSystemWatcher 應搭配使用，事件來源細節依 [官方 API](https://code.visualstudio.com/api/references/vscode-api) 驗證。所有門檻與重現方式見 [ROADMAP.md](ROADMAP.md)。
