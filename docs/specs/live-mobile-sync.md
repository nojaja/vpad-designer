# 機能仕様書：WebRTC + trystero + QR 実機検証同期（`live-mobile-sync`）

## 1. 概要

PCのエディタモード（Host）とスマートフォンの実機検証モード（Client）を **WebRTC + `trystero` + QRコード** で接続し、PC側で「最後に『実行』した設定」をスマホ実機へ即時反映・ライブ検証するための通信およびクライアントUI仕様を定義する。

## 2. 接続・同期シーケンス

```text
[PC Editor (Host)]                                         [Smartphone (Client)]
       |                                                             |
  1. [▶ 実行] 押下                                                    |
     lastRunSnapshot = deepClone(draftDocument)                      |
     rev = 1                                                         |
       |                                                             |
  2. [共有] 押下                                                      |
     roomId = generateRoomId() (例: 8桁英数字)                        |
     joinRoom({ appId: 'vpad-designer-v1' }, roomId)                 |
     QRコード表示: https://<host>/?mode=client&room=<roomId>          |
       |                                                             |
       | <--------------- 3. スマホカメラでQR読取＆アクセス -----------|
       |                  joinRoom({ appId: 'vpad-designer-v1' }, roomId)
       | <--------------- 4. WebRTC P2P接続確立 (onPeerJoin) --------|
       | <--------------- clientHello { clientId, viewport } --------|
       |                                                             |
       | ---------------- 5. syncSnapshot { rev: 1, project } ------>|
       |                                          VPadRuntime初期化＆全画面描画
       | <--------------- 6. clientAck { clientId, appliedRev: 1 } --|
       |                                                             |
  7. [■ 停止] -> レイアウトを編集（この間スマホ画面は rev: 1 を維持）     |
       |                                                             |
  8. 新たに [▶ 実行] 押下                                             |
     lastRunSnapshot = deepClone(draftDocument)                      |
     rev = 2                                                         |
       | ---------------- 9. syncSnapshot { rev: 2, project } ------>|
       |                                          トースト表示＆新設定へ自動更新
       | <--------------- 10. clientAck { clientId, appliedRev: 2 } -|
```

## 3. P2P通信仕様（`trystero`）

* **App ID:** `vpad-designer-v1`
* **Room ID:** 暗号論的乱数による推測困難な8〜12文字（例：`a7k9m2p4`）。ホストセッションごとに生成し、共有モーダルで再生成（切断＆新ルーム開設）も可能。
* **ストラテジー・リレー設定:** `trystero`（`@trystero-p2p/nostr`）を採用。デフォルトリレー群には閉鎖済みまたは互換性の低いリレーが含まれるため、Host・Client 双方で疎通確認済みの安定 Nostr リレー群（`VPAD_NOSTR_RELAY_URLS`: `wss://relay.snort.social`, `wss://relay.ditto.pub`, `wss://nos.lol`, `wss://relay.primal.net`, `wss://yabu.me`）を `relayConfig.urls` へ明示指定し、`warnOnRelayFailure: false` を設定する。なお `wss://relay.damus.io` は Cloudflare 側の接続制限により WebSocket 接続失敗が断続的に発生するため除外している。
  * **時刻同期の注意:** Nostr の ephemeral event（kind 20000番台）は送信元端末の `Date.now()` を `created_at` として署名されるため、PC またはスマホのシステム時計が現在時刻から大きくズレているとリレーから `invalid: ephemeral event expired` として拒否される場合がある。接続が不安定な場合は端末の自動時刻設定を確認する。
* **複数クライアント対応:** 1つのPCホストに対し、複数のスマホ・タブレット（例：異なるOSのスマートフォン同士やタブレットとスマホ）を同時接続でき、PCで「実行」を押すと接続中の全クライアントへブロードキャスト更新される。
* **接続診断・エラー監視:** Host・Client 双方で `getRelaySockets()` による Nostr リレー WebSocket 接続状態（接続数・各リレーの `OPEN`/`CONNECTING`/`CLOSED`）および `room.onError`（`relay-failed`, `peer-connect-failed`, `handshake-failed`, `decrypt-failed` 等）を監視し、P2P接続の詰まり箇所（リレー未接続・SDP/ICE失敗・スナップショット未着）を切り分け可能にする。

### 3.1 メッセージペイロード定義

```ts
// Host -> Client：最後に「実行」したスナップショット配信
export interface SyncSnapshotPayload {
  rev: number;
  sentAt: number;
  displayOptions: {
    showGrid: boolean;
    showThumbZone: boolean;
    showAnnotations: boolean;
    showHud: boolean;
  };
  project: VPadProject; // lastRunSnapshot
}

// Host -> Client：表示トグル変更の軽量同期（任意）
export interface SyncDisplayOptionsPayload {
  showGrid: boolean;
  showThumbZone: boolean;
  showAnnotations: boolean;
  showHud: boolean;
}

// Client -> Host：接続挨拶＆端末情報通知
export interface ClientHelloPayload {
  clientId: string;
  deviceLabel: string; // 例: "Smartphone (844x390)"
  screenW: number;
  screenH: number;
  dpr: number;
}

// Client -> Host：スナップショット適用完了通知
export interface ClientAckPayload {
  clientId: string;
  appliedRev: number;
}
```

### 3.2 エッジケース・初期状態ルール

1. **未実行のまま「共有」を開いた場合:**
   * ホスト側でまだ一度も「実行」が押されていない状態でクライアントが接続した場合、初期スナップショット（`rev: 0`）として現在の `draftDocument` を一度だけ送信するか、未実行バナーを表示する。標準仕様では **「初回接続時は未実行なら `rev: 0` として現在設定を配信し、以後はホストが『実行』を押下するたびにのみ `rev` をインクリメントして配信する」** ことで、QR読み取り直後の待ち時間をなくす。
2. **スマホ側の一時切断・リロード:**
   * クライアントが再接続（`onPeerJoin`）すると、ホストは即座に最新の `lastRunSnapshot` を再送する。
3. **JSONペイロードサイズ対策:**
   * `.vpad.json` はテキストのみで通常 5KB〜30KB 程度であり WebRTC DataChannel の制限内に十分収まるが、念のため最大サイズチェック（例：256KB上限）を行う。

## 4. PC側「共有」モーダル仕様

* **QRコード表示:** スマホの標準カメラで確実に読み取れるサイズ（220×220px以上、高コントラスト白背景＋クワイエットゾーン確保）。
* **URLコピー＆テストリンク:** クライアントURLのコピーボタンおよび「別タブでプレビュー（PCデバッグ用）」リンク。
* **接続クライアント一覧:** 接続中の端末リスト、各端末の適用済みリビジョン（`v3 同期済`）、最終同期時刻を表示。
* **ホスト接続診断表示:** 共有モーダル内にホスト自身の Nostr リレー接続状況（接続済みリレー数 / 全設定リレー数）および `room.onError` 等で検知した通信エラー内容を表示し、ホストが接続待ち受け可能状態にあるかを確認できるようにする。
* **ルーム状態表示:** 共有中の場合はツールバーの「共有」ボタンに緑ドットと接続台数バッジ（例：`共有 (1)`）を常時表示する。

## 5. スマホ実機検証クライアント UI仕様（`?mode=client&room=...`）

* **起動時フロー（接続選択 → 待機 → 同期実行）:**
  * クライアント画面を `?mode=client&room=<roomId>` の共有URLで開いた場合は、初回から自動的に該当ルームへ接続してスナップショット受信待機状態へ移行する（`room` を保存して次回以降の再接続候補にも保持する）。
  * `room` 未指定の `?mode=client` で開いた場合は、即座に待機画面へ入らず **接続選択画面** を表示する。
  * **「再接続」ボタン:** `localStorage`（またはURLクエリ）に保存された前回の `roomId` を使って WebRTC ルームへ接続し、スナップショット受信待機画面へ移行する。前回の `roomId` が未保存の場合は非活性とする。
  * **「新規接続」ボタン:** ブラウザのカメラAPI（`getUserMedia({ video: { facingMode: 'environment' } })`）を起動し、インラインのQRスキャナー（`jsQR`）でPC側の共有QRコードを読み取る。有効な `roomId`（`?mode=client&room=...` 形式URLまたはルームID文字列）を検出したらカメラを停止して `roomId` を保存し、そのまま接続して待機状態へ移行する。カメラ非対応・権限拒否・非HTTPS環境向けにキャンセルボタンおよびルームID/URL手入力フォールバックを提供する。
* **スナップショット受信待機UI（接続診断・再試行）:**
  * 待機中は「Room ID」「経過時間」「Nostrリレー接続数」「3段階の進捗ステップ（1. リレー経由でホスト探索 / 2. WebRTC P2P接続確立 / 3. 初回スナップショット受信）」を表示する。
  * `room.onError` やリレー接続数（`openRelays === 0` の場合、`totalRelays === 0` を含めリレー未接続と判定）および経過時間（10秒以上）に基づき、ホストが見つからない・ホスト側の問題と断定せず、実態に即した状態（リレー未接続／WebRTC P2P接続失敗／P2P接続確立のタイムアウト（クライアント側の通信経路・時刻ズレ・再試行、またはホスト側待機状態の確認）／スナップショット未受信／切断）と対処ヒント、およびセッションを張り直す「再試行」ボタンを表示する。
* **起動時全画面表示:**
  * クライアント起動時（および初回タッチ時）に Fullscreen API（`requestFullscreen`）を呼び出し、全画面表示へ移行する。ブラウザ制約により自動移行できない場合でも、初回タッチおよびステータスチップの全画面ボタンから即座に全画面化できる。
  * iPhone Safari は要素の Fullscreen API に非対応のため、ホーム画面Webアプリ（`apple-mobile-web-app-capable` + `black-translucent`）としての起動を推奨し、Safari タブ内で開いている場合は接続前画面に「ホーム画面に追加」の案内を表示する（詳細: [`mobile-device-safe-area.md`](./mobile-device-safe-area.md) §3.6）。
* **実機サイズ適応レイアウト（レイヤー起点ベース配置）:**
  * ヘッダーや解説パネルは一切表示せず、パディングなしの `100dvh × 100vw` コンテナの実測サイズでキャンバスを物理画面の端まで全面描画する。操作部品は実機の `env(safe-area-inset-*)` の内側を起点に配置し、仮想ノッチは描画しない（詳細: [`mobile-device-safe-area.md`](./mobile-device-safe-area.md)）。
  * 既存の全画面表示仕様に準拠し、各種モバイルブラウザでスクロール・ピンチズーム・長押しメニューを完全抑止（`touch-action: none`, `user-select: none`）。
  * クライアントの論理キャンバスサイズは実機ビューポートサイズに動的に合わせ、各コントローラUI部品を所属レイヤーの起点（`left`: 左下 / `center`: 中央下 / `right`: 右下 / `top-left`: 左上 / `top-center`: 中央上 / `top-right`: 右上）から配置する。
* **端末回転・向き固定（`allowOrientationSwitch`）対応:**
  * `canvas.allowOrientationSwitch === false` かつ `canvas.orientation === 'landscape'`（または `'portrait'`）の場合、実機が縦持ち状態（または異なる向き）であっても、画面を90度回転させて指定向きの表示画面として強制表示し、ポインター入力座標も回転に合わせて逆変換する。
  * `allowOrientationSwitch !== false` の場合は実機の現在サイズに合わせてそのまま全画面配置する。
* **極小フローティングステータスチップ:**
  * 画面上端中央（`env(safe-area-inset-top)` の内側、親指操作と干渉しない安全位置）に極小ピルを表示：`● LIVE v3` / リセット（`↺`）/ 表示オプション（グリッド・サムゾーン・注釈の簡易切替）/ 全画面要求ボタン（Fullscreen API対応端末向け）。
* **更新フィードバック:**
  * PC側で新たに「実行」が押されて `syncSnapshot` を受信すると、ランタイムを最新レイアウトへ即時差し替え、画面上部に短時間のトースト（`Updated to v4`）を表示する。

## 6. 受入条件（Acceptance Criteria）

- [ ] PC側「共有」ボタンからQRコードが発行され、スマホで読み取ると専用サーバーなしで WebRTC 接続が確立すること。
- [ ] クライアント画面で待機状態に入る前に「再接続」と「新規接続」を選択でき、「再接続」で前回ルームへの接続、「新規接続」でカメラによるQR読み込み接続ができること。
- [ ] クライアント接続時、PC側で最後に「実行」とした設定（`lastRunSnapshot`）でコントローラーが表示され、マルチタッチで実際に操作できること。
- [ ] PC側で「停止」→ 部品位置やプロパティを変更しても、スマホ画面は変更されず前回の実行設定を維持すること。
- [ ] PC側で再度「実行」を押下すると、接続中のスマホ実機画面が自動的に最新レイアウトへ更新され、PC側に同期完了（ACK）が表示されること。
- [ ] Host側共有モーダルおよびClient側待機画面の双方で、リレー接続状況とWebRTCエラー診断が確認でき、応答停滞時の原因切り分けと再試行が行えること。
- [ ] スマホ実機で開いた際、ブラウザの不要なスクロールや拡大が起きず、コントローラーフレームが全画面フィット表示されること。
- [ ] スマホ実機でキャンバスが物理画面の端まで描画され（黒帯なし）、仮想ノッチが二重表示されないこと（[`mobile-device-safe-area.md`](./mobile-device-safe-area.md) の受入条件を満たすこと）。