<!-- =============================================================================
HYDRA-UMC-MQTT-BROKER - MQTT broker for telemetry and integrations
Copyright (C) JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
GPL-3.0-or-later - see LICENSE
============================================================================= -->

<p align="center">
  <img src="images/HYDRA_UMC_BANNER.svg" alt="HYDRA-UMC-MQTT-BROKER banner" width="100%">
</p>

# 📡 HYDRA-UMC-MQTT-BROKER

<p align="center"><a href="README.md">🇺🇸 English</a> | <a href="README_spa.md">🇪🇸 Español</a> | <a href="README_fra.md">🇫🇷 Français</a> | <a href="README_ita.md">🇮🇹 Italiano</a> | <a href="README_deu.md">🇩🇪 Deutsch</a> | <a href="README_zho.md">🇨🇳 简体中文</a> | 🇯🇵 <b>日本語</b> | <a href="README_por.md">🇵🇹 Português</a></p>

### 🚀 IoT および外部統合向けの軽量テレメトリブリッジ

<p align="center">
  <img src="https://img.shields.io/badge/License-GPL%203.0--or--later-blue.svg" alt="GPL 3.0 or later">
  <img src="https://img.shields.io/badge/Protocol-MQTT%203.1.1-orange.svg" alt="Protocol">
  <img src="https://img.shields.io/badge/Feature-Pub%20%2F%20Sub%20Telemetry-blue.svg" alt="Feature">
  <img src="https://img.shields.io/badge/Tests-351%20passing-2ea44f.svg" alt="Tests">
  <img src="https://img.shields.io/badge/Version-0.2.7-0f6cbd.svg" alt="Version">
  <img src="https://img.shields.io/badge/Maturity-functional-0F6CBD.svg" alt="Maturity">
</p>

---

**正直な現状確認 - 今日実際に動くもの:** ブローカーのトランスポート層(`src/server.ts`)、トピック ACL(`src/acl.ts`)、そして CONNECT 認証(`src/auth.ts`)は本物であり、テスト済みである(30 ファイルにわたり 351 件のテストが成功)。`tsc --noEmit` もクリーンである。これらはモック化された内部実装に対する分離された単体テストではない——`tests/server.test.ts` は本物の TCP ソケットを介して本物の `mqtt` クライアントライブラリを、実際に稼働している本物の Aedes ブローカーに接続しており、まさにこの方法で実際のバグ(Aedes 1.x の `broker.listen()` ステップが省略され、すべての CONNECT が静かにハングしていた問題)が実際に発見された。MQTT over WebSocket リスナーとペイロードサイズ制限も同様である: 本物で、オプトインであり、ブローカーレベルでテストされている。`hydra/swarm/...` トピックは HYDRA-UMC-SERVER の MQTT ブリッジ（既定ではオフ。その `docs/MQTT_BRIDGE.md`）が、`hydra/bridges/<name>/...` トピックは 5 つの外部マシンブリッジが公開する。`tests/discovery-broker.test.ts` は提案する ACL のもとで swarm トピックを実際のブローカーに対して実行する。mDNS の告知とブリッジの Home Assistant 設定は実在するが、オプトインで既定ではオフである（`MQTT_MDNS=1`、`MQTT_HOME_ASSISTANT=1`）。これらは実際のブローカーとシミュレートしたネットワークで検証したもので、マルチキャストのある実ネットワークや実際の Home Assistant ではない。これまでに何が実際に出荷されたかは `CHANGELOG.md` を参照。

---

> **安全性とセキュリティの現状:** このエコシステムは認証された安全システムではありません。ハードウェアの E-STOP 経路、ファームウェアが強制する制限やインターロックはまだありません。動作コマンドはベンチ上で実機を動かし、停止させました。対象は独自ファームウェアの Parol6 アーム、3D プリンター、CNC、ピックアンドプレース機です(レーザーは未実施)。CAN による停止チェーンは実装済みですが、コンピューター上でしか試験していません。ここでの停止はいずれも安全機能ではありません。ファームウェアイメージは CRC-32 と Ed25519 署名で検査し、リリースビルドは公開済みの開発用鍵を拒否します(リレーの先の URTC のブートローダーは共有鍵を使わなくなりました。メイン基板が公開鍵の表に対して Ed25519 のレコードを検証し、拡張ボードはメイン基板がそのイメージ自体を確認した場合にだけイメージをインストールします)。TLS と相互 TLS は任意で、既定では無効です。独自基板はまだ実装も試験もされていません。ここに書かれた内容を人の安全のために頼る前に、[セキュリティベースライン](https://github.com/JuanenRac/HYDRA-UMC-DOCS/blob/main/docs/SECURITY_BASELINE.md)と[脅威モデル](https://github.com/JuanenRac/HYDRA-UMC-DOCS/blob/main/docs/THREAT_MODEL.md)をお読みください。

---

## 📋 ひと目で

| | |
|---|---|
| バージョン | `0.2.7` |
| 成熟度 | 機能する |
| テスト | 351 (`npm test`) |
| 技術 | Node.js / TypeScript / Aedes MQTT broker (MQTT 3.1.1) / MQTT over WebSockets (ws) / TLS and mutual TLS (optional) |
| 対象 | HYDRA-UMC セルの Raspberry Pi CM5 |
| 実機での確認 | 対象外：ここにあるものはハードウェア上では動きません |

**移動：** [概要](#-概要) · [アーキテクチャ](#-アーキテクチャ) · [設定](#-設定) · [クイックスタート](#-クイックスタート) · [テスト](#-テスト) · [リポジトリの構成](#-リポジトリの構成) · [関連プロジェクト](#-関連プロジェクト)

## 🚦 プロジェクトの状況

各行はこのリポジトリの一部分で、信号は今日どこまで進んでいるかを示します。計画ではなく、リポジトリが示せるもの（テスト、ビルド、実行）に基づいて書かれています。

🟢 完了・検証済み · 🟡 動作する（既知の制限あり） · 🟠 一部のみ、または未検証 · 🔴 未実装または動作しない · ⚪ 対象外

| 領域 | 状態 | ここでの意味 |
|---|---|---|
| ソフトウェア | 🟡 | 主な目的では動作します。足りない点はこの README の正直さの確認に書かれています |
| テスト | 🟢 | 自動テスト 351 件。変更のたびに実行されます |
| 実機 | ⚪ | 対象外：ここにあるものはハードウェア上では動きません |
| インターフェースとプロトコル | 🟡 | 提供するルートやメッセージは文書化され、クライアントで試験済みです。すべてのクライアントがまだ使ったわけではありません |
| 連携 | 🟡 | メッセージとルートは SDK の共通契約に照らして検証されていますが、実機と一緒に動かしたことはありません |
| セキュリティ | 🟡 | アクセス制御、入力の制限、署名のいずれかは実装されコンピューター上で試験済みですが、プロジェクト外の誰もレビューしていません |
| デプロイ | 🟠 | リリースとして公開し、保守者が実際に使っています。新しい環境へのインストールは文書化されていますが記録はありません |
| 運用 | 🟡 | Prometheus テキスト形式の /metrics と健全性の概要を公開しますが、監視ダッシュボードにはまだ接続していません |
| ドキュメント | 🟢 | 8 言語の README。変更のたびにマニフェストと照合されます |

## 🎯 概要

**HYDRA-UMC-MQTT-BROKER** は、HYDRA-UMC エコシステム向けの軽量な非同期
メッセージングインターフェースを提供します。外部の IoT デバイス、
ダッシュボード、ホームオートメーションシステム（Home Assistant など）
がロボットのテレメトリを購読し、コマンドを発行できるようにします。

MQTT 3.1.1 標準を実装しており(Aedes 経由、実機で検証済み - 下記アーキテクチャ参照)、最小限のオーバーヘッドで高効率なデータ
配信を提供します。モバイルアプリや低帯域幅のリモート監視に最適です。

### 主な機能：
* 🔌 **外部マシンブリッジ:** `HYDRA-UMC-BRIDGE-CNC`/`-LASER`/`-OPENPNP`/`-PRINTER3D`/`-ROS2` はそれぞれ、独自の `hydra/bridges/<name>/...` トピックを通じてこのブローカーに到達する —— `docs/BRIDGE_TOPICS.md` を参照。*(実装済み)*
* 📡 **パブリッシュ/サブスクライブ テレメトリ：** 関節角度、工具状態、システムの健全性のサブミリ秒単位の配信。*(HYDRA-UMC-SERVER の MQTT ブリッジとして実装済み、既定ではオフ: ロボットの状態は `hydra/swarm/...` にあり、このブローカーはそれを運び ACL を適用する)*
* 🛠️ **ディスカバリーサポート：** mDNS と Home Assistant 自動検出により、簡単にセットアップできます。**(実装済み、オプトインで既定ではオフ: `MQTT_MDNS=1` による mDNS 告知と `MQTT_HOME_ASSISTANT=1` によるブリッジの Home Assistant 設定。`docs/SWARM_AND_DISCOVERY.md` を参照)*
* 🔐 **トピックセキュリティ：** 特定のロボットトピックの読み書きに対する、クライアント ID プレフィックスごとの実際に検証可能な ACL——ワイルドカードを使った SUBSCRIBE が、そのルールより広いアクセス権を得ることは決してありません。*(実装済み)*
* 🪪 **クライアント認証：** 任意の MQTT CONNECT ユーザー名/パスワード認証（`MQTT_AUTH_JSON`）により、ACL に検証済みのセッション ID を提供します——各認証情報自身が要求する `clientIdPrefix` も強制されるため、有効だが権限の低い認証情報が、より高い権限を持つ別のクライアント ID を単純に選んでその ACL 権限を継承することはできません。*(実装済み。ACL と組み合わせて使用)*
* 📏 **ペイロードサイズ制限：** PUBLISH のペイロードサイズに対する実際のオプトイン方式の上限で、`MAX_PAYLOAD_BYTES` で設定可能です。*(実装済み)*
* ⚡ **WebSocket サポート：** ブラウザベースのクライアント向けの MQTT over WebSocket——同じブローカーインスタンス上で、既存のプレーン TCP と並ぶ本物のオプトイン第2リスナー(`wsPort` オプション / `MQTT_WS_PORT` 環境変数、デフォルトポート 8083)。*（実装済み）*
* ⏳ **retained メッセージの有効期限：** retained メッセージ向けの本物のオプトイン TTL(`retainedTtlMs` オプション / `MQTT_RETAINED_TTL_MS` 環境変数)——制限より古い retained 状態は、以後すべての購読者に永久に配信され続けるのではなく、実際に消去される。*（実装済み）*
* 🛡️ **本番ポリシー：** 本番起動（Dockerfile が設定する `NODE_ENV=production`）では、`MQTT_AUTH_JSON` と `MQTT_ACL_JSON` がない場合、16 文字未満または例のパスワードの場合、すべての認証情報のプレフィックスを網羅する ACL ルールがない場合は起動を拒否します。`MQTT_ALLOW_ANONYMOUS=1` は、意図的にオープンなラボ用ブローカーであることを示します。ACL はクライアントが選んだクライアント ID ではなく、認証情報が証明した ID（その `clientIdPrefix`）で評価されます。`MQTT_RETAINED_TTL_MS` で別の指定がない限り、retained メッセージは 24 時間で期限切れになります。`MQTT_BIND_HOST` / `MQTT_METRICS_HOST` でリスナーがバインドするインターフェースを選べます。クライアントIDの接頭辞が重なる認証情報も拒否します（`MQTT_ALLOW_OVERLAPPING_PREFIXES=1` で許可）。本番起動で期限切れになるのは retained のコマンドだけで、状態・可用性・設定は残ります(`MQTT_RETAINED_TTL_MS` を設定するとすべての retained メッセージが期限切れになります)。 *（実装済み）*
* 🔏 **署名付きコマンドの封筒（任意）：** `MQTT_REQUIRE_COMMAND_ENVELOPE=yes` を指定すると、`hydra/bridges/<name>/cmd/job` への PUBLISH のうち、retained のもの、JSON でないもの、署名のないもの（`issued_at_ms`、`expires_in_ms`、64 桁の `signature` がない）、期限切れのもの、未来に発行されたもの、有効期間が長すぎるものをブローカーが拒否し、ブリッジには届きません。署名そのものは鍵を持つブリッジが検証します。既定ではオフです。唯一の例外として、期限切れでも ABORT フェーズの `cmd/job` は転送され（署名が不正なものはブリッジが引き続き拒否します）、ログに記録されます。 retained のコマンドはこの設定に関係なく拒否されます。`MQTT_COMMAND_ENVELOPE_ALL=yes` は停止と読み取り以外のすべてのコマンドにエンベロープを要求します。 *（実装済み）*
* 🔐 **ループバック以外では TLS：** 平文の MQTT リスナーがこのマシンの外に開いていて（既定はすべてのインターフェース）TLS が設定されていない場合、本番起動は実行を拒否します。`MQTT_BIND_HOST` で `127.0.0.1` に束縛するか、TLS を設定するか、信頼できるネットワークを `MQTT_ALLOW_PLAINTEXT=1` で意図的に受け入れてください。ループバックにない平文リスナーについては、起動のたびに警告が出ます。*(実装済み)*
* 🔒 **TLS：** 実際に動作するオプションの TLS 上の MQTT（`MQTT_TLS_CERT` / `MQTT_TLS_KEY`、ポート 8883、`MQTT_WSS_PORT` による安全な WebSocket）と、オプションの相互 TLS（`MQTT_TLS_CA` と `MQTT_TLS_REQUIRE_CLIENT_CERT=1`）。*（実装済み）*
* 🧰 **ハッシュ化パスワード・証明書による識別・遅いクライアントへの制限(すべて任意):** `MQTT_AUTH_JSON` のパスワードは `scrypt$...` として保存できます(`npm run hash-password` で作成。平文パスワードも引き続き使え、ハッシュはイベントループの外で計算されます)。`MQTT_TLS_CERT_IDENTITY=1`(相互 TLS と併用)は、検証済みクライアント証明書の CN でクライアントを識別し(CN はクライアント ID の接頭辞である必要があります)、パスワードなしでその名前の ACL を適用します。`MQTT_CONNECT_TIMEOUT_MS`、`MQTT_KEEPALIVE_LIMIT_SECONDS`、`MQTT_QUEUE_LIMIT` は、接続が閉じられるまでにどれだけの時間・どれだけ貪欲に振る舞えるかを制限します。すべて既定では無効です。 *(実装済み)*
* 📊 **Prometheus メトリクス：** 実際に動作するオプションの `GET /metrics` リスナー（`metricsPort` オプション / `MQTT_METRICS_PORT` 環境変数、デフォルトポート 9883）が、接続クライアント数、受信メッセージ数、ACL 拒否数、入出力バイト数を報告します。*（実装済み）*

## 🧩 HYDRA-UMC での役割

**HYDRA-UMC-MQTT-BROKER** はエコシステムのメッセージハブです。クライアントごとの認証（任意）とトピック ACL を備えた MQTT 3.1.1 ブローカー（Aedes）で、ダッシュボード、ホームオートメーション、機械ブリッジ（`HYDRA-UMC-BRIDGE-*`）、`HYDRA-UMC-SERVER` の間に立ちます。メッセージを中継するだけで、安全の判断は受信側に残ります。

> **プラットフォーム：** この README の「CM5」は、現在動作している試験用ベンチを指します。HYDRA-UMC の目標プラットフォームは NVIDIA Jetson Orin NX 16 GB ですが、これは製作も試験もされていない設計です。

## 🏛️ アーキテクチャ

<p align="center">
  <img src="images/architecture.svg" alt="HYDRA-UMC-MQTT-BROKER architecture" width="100%">
</p>

<details>
<summary>図のテキスト版（Mermaid）</summary>

```mermaid
flowchart TD
    HYDRA["HYDRA-SERVER"] --> PUB["MQTT Publish"]
    PUB --> TOPIC["hydra/swarm/robot_1/joints"]
    PUB --> TOPIC2["hydra/swarm/robot_1/tool"]
    SUB["External Client"] -- Subscribe --> TOPIC
    SUB -- Publish Command --> CMD["hydra/swarm/robot_1/cmd/jog"]
    CMD --> HYDRA
```

</details>

### MQTT トピック構造

**注:** 上記の `hydra/swarm/...` トピックは HYDRA-UMC-SERVER の MQTT ブリッジ（既定ではオフ。その `docs/MQTT_BRIDGE.md` を参照）が公開し、このブローカーはそれを運び、ACL を適用する（`docs/SWARM_AND_DISCOVERY.md` に、実際のブローカーに対して検証を走らせる ACL がある）。今日ほかに実在し配線されているトピックは、5 つの外部マシンブリッジの `hydra/bridges/<name>/...` 名前空間（`docs/BRIDGE_TOPICS.md` を参照）と HYDRA-UMC-BRIDGE-AMR 独自の VDA 5050 トピック形状である。

### アーキテクチャと設計上の決定

* **HYDRA-UMC-GATEWAY-INDUSTRIAL のサブモジュールではなく兄弟プロジェクトである理由。** 各プロトコルアダプターは個別にデプロイ/再起動可能なプロセスです——ブローカーの問題が、それと並行して動作する OPC-UA や MTConnect アダプターをダウンさせることは決してありません。
* **外部ブローカーに発行するクライアントではなく、実際の MQTT ブローカーである理由。** ブローカー自体を所有することで、このセル自身のイベントストリーム（ロボットの状態変化、アラーム）が、外部管理された別のブローカーが到達可能であることに依存することなく、工場ネットワーク上の任意の MQTT サブスクライバーに提供されます。
* **`src/server.ts` が意図的に薄い理由。** Aedes が実際の MQTT プロトコル処理（CONNECT/PUBLISH/SUBSCRIBE のフレーミング、QoS、保持メッセージと遺言メッセージ）を担当します。このファイルは Aedes が必要とする素の TCP トランスポート、オプションの MQTT-over-WebSocket リスナー、ACL/認証/ペイロード上限の配線、そしてプロセスレベルのロギングだけです。`buildBroker()` はエクスポートされており、テストが一時ポートで実際のブローカーを起動し、実際の MQTT クライアントを接続できます。
* **エコシステムの他の部分との関係。** HYDRA-UMC-GATEWAY-INDUSTRIAL の下の兄弟サービスです——HYDRA-UMC-SERVER 自身のイベントストリームを実際の MQTT トピックへとブリッジします。
* **ここで実際のバグが発見され、修正されました：ブローカーは実際には一度もクライアントを受け入れていませんでした。** Aedes 1.x では永続化/mqemitter のセットアップが明示的な非同期ステップ `broker.listen()` に移されました（0.x のファクトリ関数形式からの実際の API 変更）。これを呼ばないと、実際の `CONNECT` は実際の TCP ソケット経由でブローカーに到達するものの、クライアント自身の connack タイムアウトが発火するまで静かにハングし続けます——ブローカーは「稼働中」に見えました（ポートは接続を受け付けていました）が、どのクライアントも実際にはセッションを完了できませんでした。これは本プロジェクト自身のテストで実際の `mqtt` クライアントがタイムアウトしたことから発見されたものであり、コードの検査によるものではありません。`tests/server.test.ts` は現在、実際の MQTT クライアントライブラリを実際のソケット経由で実際のブローカーに接続します——CONNECT、PUBLISH の配信、トピックの分離、保持メッセージ、すべて実際にテストされています。
* **トピック ACL がフィルターの重なりだけでなく、サブスクリプションの*スコープ*を検証する理由。** クライアント自身の SUBSCRIBE リクエストはそれ自体がフィルターであり、`+`/`#` のワイルドカードを含むことができます——「要求されたフィルターが許可されたフィルターと重なっているか」を単純に確認するだけでは、クライアントが自身のルールが実際に許可する範囲（例：`hydra/robots/+/status`）よりも広いワイルドカード（例：`hydra/robots/#`）でサブスクライブし、決して認可されていないトピックを気づかれずに閲覧できてしまいます。`src/acl.ts` の `isSubscriptionWithinScope()` は、その代わりに実際にセグメントごとの検証を行います——これは実際のテストで証明されており、その中にはロボット自身がワイルドカード SUBSCRIBE で自分のスコープを拡大しようとする試みが拒否されるテストも含まれています。
* **拒否された PUBLISH が、1 件のメッセージを NACK するだけでなく、接続全体を閉じる理由。** これは Aedes 自身の実際の挙動です（ドキュメントから推測したのではなく、実際のクライアントをそれに対して実行して検証済みです）——`authorizePublish` がエラーを返すと、クライアントの接続が破棄されます。ここでの ACL/ペイロード制限の設計は、この挙動に逆らうのではなく、それに合わせています。ACL 違反によって繰り返し切断されるクライアントは、そのデバイスの設定を修正すべきだという明確で分かりやすいシグナルであり、気づかれないまま静かに破棄されるメッセージではありません。
* **ACL/ペイロード制限の設定が、設定ファイルではなく環境変数（`MQTT_ACL_JSON`/`MAX_PAYLOAD_BYTES`）にある理由。** これは本プロジェクトの既存の `PORT` の慣例（`.env.example` を参照）や、実際のデプロイ方法（マウントされたファイルではなく、systemd/Docker の環境変数）に一致しています——`parseAclConfig()` は、不正な形式の JSON に対して静かに無防備なまま起動するのではなく、起動時に大きな失敗として検出します。
* **このブローカーが MQTT v5 ではなく MQTT 3.1.1 を話す理由。** `aedes@1.1.1`(固定された依存関係)は MQTT 3.1/3.1.1 のみを実装しています——実際に `protocolVersion: 5` を指定した本物の `mqtt` クライアントを接続して検証したところ、ブローカーは能動的にこれを拒否しました(`Connection refused: Unacceptable protocol version`)。これは Aedes 自身のアップストリームドキュメント(MQTT 5.0 サポートは未リリースの別ブランチにある)とも一致します。このエコシステムのすべてのクライアント(`mqtt_transport.py` 系ブリッジ、`Vda5050Publisher`、本リポジトリ自身のテスト)はすでに 3.1.1 でしかネゴシエートしていないため、これは動作変更ではなくドキュメントの修正です。

## 🖼️ スクリーンショット

テストベンチで架空のサンプルデータを使って撮影したもので、実際の設備は接続されていません。

<p align="center">
  <img src="images/screenshots/broker.png" alt="稼働中のブローカー" width="100%">
</p>

<p align="center"><em>ローカルクライアントがテストメッセージを送受信し、ブローカーは接続を記録してメトリクスを公開します。</em></p>

## ⚙️ 設定

待ち受けポートは、まず `HYDRA_UMC_BROKER_PORT` から読み取ります。共有の `PORT` は最後の手段として引き続き使え、警告を表示します。そのため、複数のサービスで共有する環境ファイルがブローカーを他のサービスのポートへうっかり置くことはありません。

## 🚀 クイックスタート

Node.js 20 以上と npm が必要です。

```bash
npm install
npm test
npm run build
npm start
```

## 🧪 テスト

`npm test` で自動テスト 351 件を実行します。 ハードウェアも、このマシンの外にあるものも必要ありません。

CI は `HYDRA_UMC_CI=1 python tools/ci_validate.py` を実行し、マニフェスト、文書、8 つの README、図を検査します。

## 🏗️ ビルドとリリース

### 必要条件
- [Node.js](https://nodejs.org/)（v18 以上を推奨）
- npm

### インストール
```bash
npm install
```

### 開発モード
`tsx` を使用してブローカーを直接実行します（バンドラーなし）：
- **Windows：** `dev.bat` をダブルクリックするか、`npm run dev` を実行
- **Linux/Mac：** `./dev.sh` または `npm run dev` を実行

### プロダクションビルド
esbuild を使用してブローカーを単一のデプロイ可能なファイルにバンドル
します：
- **Windows：** `build.bat` をダブルクリックするか、`npm run build` を実行
- **Linux/Mac：** `./build.sh` または `npm run build` を実行

その後、次のコマンドで起動します：
```bash
npm start
```

ブローカーは `0.0.0.0:1883`（プレーンな MQTT/TCP、IANA に登録された
デフォルトポート）でリッスンします——任意の MQTT クライアント
（`mosquitto_sub`、Home Assistant、MQTT Explorer など）を
`<host>:1883` に向けてください。

### バージョン管理
`npm run build` はサーバーをバンドルするだけでバージョンを変更せず、`python tools/hydra_project_tool.py bump` が
超えると major に繰り上がる）、2 桁のセグメントに到達することはあり
ません（`0.0.9` -> `0.1.0`、`0.0.10` にはなりません）。

## 📂 リポジトリの構成

<p align="center">
  <img src="images/repository-structure.svg" alt="Repository structure of HYDRA-UMC-MQTT-BROKER" width="100%">
</p>

<details>
<summary>ツリーのテキスト版</summary>

```text
HYDRA-UMC-MQTT-BROKER/
├── src/                       ソースコード（Node/TypeScript —— ブローカー、ブリッジ、セキュリティ）
├── tests/                     Vitest スイート —— ACL、認証、ブローカー/ブリッジの動作
├── docs/                      ドキュメントとトピックカタログ
├── images/                    README のバナーとスクリーンショット
├── scripts/                   ユーティリティスクリプト（bump-version.mjs）
├── tools/                     ci_validate.py —— CI が使用する manifest/CHANGELOG/docs の検証
├── .github/                   CI ワークフローと Issue テンプレート
├── CHANGELOG.md               各バージョンの変更点
├── Dockerfile                 コンテナイメージ
├── build-test.sh              変更を伴わないビルド確認
├── build.sh                   ビルドと検査。バージョンは変更しない
├── bump_manifest_version.py   マニフェストのバージョンを同期
├── dev.sh                     開発モード
├── hydra-umc.project.json     マニフェスト：バージョン、成熟度、ファミリー
├── package.json               パッケージのメタデータとスクリプト
└── test.sh                    テストを実行
```

</details>

## 🗺️ ロードマップと既知の制限

**現時点の既知の制限**

* **フェーズ 1：** 高速データ交換とレガシープロトコルブリッジングのための OPC-UA パブリッシュ/サブスクライブ実装。
* **フェーズ 2：** 大量の IoT デバイス管理と高い並行性のための MQTT Broker クラスター。
* **フェーズ 3：** マルチベンダーの CNC および PLC 機械統合のための MTConnect アダプターサポート。
* **フェーズ 4：** 産業用 IoT との整合性のための Sparkplug B 仕様サポートと統一テレメトリブリッジ。

## 🌍 言語

この README とリポジトリの文書は、英語・スペイン語・ドイツ語・フランス語・イタリア語・日本語・中国語・ポルトガル語（ポルトガル）の 8 言語で提供されています。8 つのファイルは同時に書かれ、同じ節と同じリンクを持つことを CI が確認します。 このリポジトリには独自の画面もメッセージカタログもないため、翻訳すべきインターフェース文字列はありません。

## 🔗 関連プロジェクト

本プロジェクトは、同じ作者(JuanenRac / Electro Hobby 3D)による HYDRA-UMC ロボティクスエコシステムの一部です。リクエストが実はこの中のどれかについてのものである可能性があるため、知っておく価値があります。

**親プロジェクト**
- **[HYDRA-UMC-GATEWAY-INDUSTRIAL](https://github.com/JuanenRac/HYDRA-UMC-GATEWAY-INDUSTRIAL)** — 実際のコマンド許可リスト/バックプレッシャー層を持つ、産業用プロトコルへ中継する統合ハブ。本リポジトリは、その自身の産業用ゲートウェイ内における特定のプロトコルアダプターとして、この親の一部を成す。

**兄弟プロジェクト** —— HYDRA-UMC-GATEWAY-INDUSTRIAL 自身の産業用ゲートウェイにおける他のプロトコルアダプター
- **[HYDRA-UMC-OPCUA-SERVER](https://github.com/JuanenRac/HYDRA-UMC-OPCUA-SERVER)** — 実際のバイナリプロトコルクライアントセッションで検証された、実際の OPC-UA アドレス空間。
- **[HYDRA-UMC-MTCONNECT-ADAPTER](https://github.com/JuanenRac/HYDRA-UMC-MTCONNECT-ADAPTER)** — 縮退モード出力を備えた、実際の MTConnect `/probe` および `/current` XML エンドポイント。

**直接関連**
- **[HYDRA-UMC-SERVER](https://github.com/JuanenRac/HYDRA-UMC-SERVER)** — すべての制御クライアントが実際に通信する、本物のヘッドレスバックエンド(REST/WebSocket) ——本アダプターが公開する状態の情報源。
- **[HYDRA-UMC-BRIDGE-CNC](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-CNC)** — GRBL ステータス/制御バイトへのアクセスを持つ、CNC セルの高レベルコーディネーター(エミュレーターに対してのみテスト済み) ——それぞれが自身の `mqtt_transport.py` を備え、自身の `hydra/bridges/<name>/...` トピック経由でこのブローカーに到達する。実際の共有トピックカタログは本リポジトリ自身の `docs/BRIDGE_TOPICS.md` を参照。
- **[HYDRA-UMC-BRIDGE-LASER](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-LASER)** — キー/筐体/インターロックの GPIO 信号 3 系統を読み取るレーザーセルのコーディネーター(模擬チップに対してのみテスト済み。レーザーの武装や発射はできない) ——それぞれが自身の `mqtt_transport.py` を備え、自身の `hydra/bridges/<name>/...` トピック経由でこのブローカーに到達する。実際の共有トピックカタログは本リポジトリ自身の `docs/BRIDGE_TOPICS.md` を参照。
- **[HYDRA-UMC-BRIDGE-OPENPNP](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-OPENPNP)** — OpenPnP ピックアンドプレースの基板フローを安全に統括する高レベルコーディネーター ——それぞれが自身の `mqtt_transport.py` を備え、自身の `hydra/bridges/<name>/...` トピック経由でこのブローカーに到達する。実際の共有トピックカタログは本リポジトリ自身の `docs/BRIDGE_TOPICS.md` を参照。
- **[HYDRA-UMC-BRIDGE-PRINTER3D](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-PRINTER3D)** — 実際にゲート制御されたジョブコマンドを持つ、Moonraker/Klipper 3D プリンター向けの安全な調整境界 ——それぞれが自身の `mqtt_transport.py` を備え、自身の `hydra/bridges/<name>/...` トピック経由でこのブローカーに到達する。実際の共有トピックカタログは本リポジトリ自身の `docs/BRIDGE_TOPICS.md` を参照。
- **[HYDRA-UMC-BRIDGE-ROS2](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-ROS2)** — 遅延インポートの rclpy ROS 2 トランスポートを持つコーディネーター(ROS 2 環境ではまだ実行していない) ——それぞれが自身の `mqtt_transport.py` を備え、自身の `hydra/bridges/<name>/...` トピック経由でこのブローカーに到達する。実際の共有トピックカタログは本リポジトリ自身の `docs/BRIDGE_TOPICS.md` を参照。
- **[HYDRA-UMC-BRIDGE-AMR](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-AMR)** — VDA 5050 MQTT パブリッシャーによる AGV/AMR フリートの調整境界(エミュレートしたフリートに対してのみテスト済み) ——同じブローカーの別の実際のクライアント。`Vda5050Publisher` は、他のブリッジが使う `hydra/bridges/...` 方式ではなく VDA 5050 自体のトピック形式で、ゲートを通過済みのディスパッチを実際の VDA 5050 `order`/`instantActions` メッセージとして送信する。

**エコシステムの他のプロジェクト**

*コアハードウェア&プラットフォーム*
- **[HYDRA-UMC](https://github.com/JuanenRac/HYDRA-UMC)** — ロボットアームのマザーボードの設計——NVIDIA Jetson Orin NX ホスト + デュアルコア STM32H757(CM5 はパイロット試験台として残る)、CAN-OTA/SPI-OTA 経由で最大 8 本のツールアームを統括することを目指す(ファームウェアは初期段階で、実装済みの基板はまだない)。
- **[HYDRA-UMC-OS](https://github.com/JuanenRac/HYDRA-UMC-OS)** — CM5 向けの再現可能な Raspberry Pi OS プロダクト層——読み取り専用エージェント、検証済み設定/プロファイル、WiFi 初回接続プロビジョニング。
- **[HYDRA-UMC-SDK](https://github.com/JuanenRac/HYDRA-UMC-SDK)** — すべてのブリッジが自身のコマンドを検証する共有 JSON-Schema 契約とソフトウェアのジョブゲート境界(認証済みの安全機能ではない)。
- **[HYDRA-UMC-CONNECTOR-HUB](https://github.com/JuanenRac/HYDRA-UMC-CONNECTOR-HUB)** — 外部マシン用コネクタのための宣言的アダプターマニフェストのレジストリとバリデーター。SDK 自身の契約という発想を外部マシンにまで拡張し、産業用ゲートウェイ系のプロジェクトを置き換えることはありません。

*コアバックエンド&クライアント*
- **[HYDRA-UMC-STUDIO](https://github.com/JuanenRac/HYDRA-UMC-STUDIO)** — リアルタイムのマルチロボット 3D 可視化を備えたウェブ制御ダッシュボード。
- **[HYDRA-UMC-SUITE](https://github.com/JuanenRac/HYDRA-UMC-SUITE)** — 複数のサーバーを同時に扱えるデスクトップ(PySide6)スウォームコマンドセンター、スタンドアロン実行ファイルとしてパッケージ化。
- **[HYDRA-UMC-ANDROID-CONTROL](https://github.com/JuanenRac/HYDRA-UMC-ANDROID-CONTROL)** — 生体認証ログインとペアリングされた Wear OS コンパニオンを備えたネイティブ Android 制御アプリ。
- **[HYDRA-UMC-IOS-CONTROL](https://github.com/JuanenRac/HYDRA-UMC-IOS-CONTROL)** — リアルタイム WebSocket 同期を備えた iOS/iPadOS 制御アプリ(SwiftUI)。
- **[HYDRA-UMC-DSI](https://github.com/JuanenRac/HYDRA-UMC-DSI)** — 本体搭載の 7 インチ DSI タッチスクリーン向けネイティブタッチ UI、CM5 自体に組み込み。
- **[HYDRA-UMC-EDITOR-URDF](https://github.com/JuanenRac/HYDRA-UMC-EDITOR-URDF)** — 完成したモデルを STUDIO 自身のカタログへ送信するデスクトップ用グラフィカル URDF 作成/編集ツール。
- **[HYDRA-UMC-EDITOR-STL](https://github.com/JuanenRac/HYDRA-UMC-EDITOR-STL)** — HYDRA-UMC-EDITOR-URDF も編集する同じモデルカタログ内で、実在するパーツを変換/置換/削除/追加するデスクトップ STL モデルエディタ。
- **[HYDRA-UMC-BRIDGE-DROIDS](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-DROIDS)** — Boston Dynamics Spot コマンド送信機能を持つ、脚型/ヒューマノイドドロイドの調整境界(エミュレーターに対してのみテスト済み)。
- **[HYDRA-UMC-BRIDGE-UAV](https://github.com/JuanenRac/HYDRA-UMC-BRIDGE-UAV)** — MAVLink コマンド送信機能を持つ、カメラ搭載 UAV の調整境界(エミュレーターに対してのみテスト済み)。

*URTC ツールプラットフォーム*
- **[URTC](https://github.com/JuanenRac/URTC)** — 物理的な Universal Robot Tool Controller 基板向けファームウェア、CAN バス経由の 25 以上のツールプロファイル。
- **[URTC-FLASHER](https://github.com/JuanenRac/URTC-FLASHER)** — URTC 基板用のデスクトップ GUI 書き込みツール、CAN-OTA およびフルチップ SWD/JTAG。
- **[URTC-TESTER](https://github.com/JuanenRac/URTC-TESTER)** — URTC 基板向けのデスクトップ CAN バスライブ診断ツール、ツールプロファイルごとに 1 パネル。
- **[URTC-WEB-STUDIO](https://github.com/JuanenRac/URTC-WEB-STUDIO)** — Web Serial API を使ったブラウザベースの URTC-TESTER の代替、ローカルインストール不要。
- **[URTC-GATEWAY](https://github.com/JuanenRac/URTC-GATEWAY)** — URTC の CAN バスの前に置くゲートウェイ：許可する識別子のリスト、レート制限、セッション鍵。コンピューター上でテスト済みで、実際のバスではまだ試していません。

*ビジョン AI ノード(Hailo-8)*
- **[HYDRA-UMC-VISION-NODE](https://github.com/JuanenRac/HYDRA-UMC-VISION-NODE)** — Hailo-8 ビジョンパイプラインの統合ハブ、段階ごとの実際のハードウェア準備状況チェック付き。
- **[HYDRA-UMC-DETECTION-HEF](https://github.com/JuanenRac/HYDRA-UMC-DETECTION-HEF)** — Hailo アーキテクチャ/チェックサムによる安全読み込み検証を備えた、実際のコンパイル済みモデルレジストリ。
- **[HYDRA-UMC-VISION-STREAMER](https://github.com/JuanenRac/HYDRA-UMC-VISION-STREAMER)** — 実際の HailoRT 統合境界を持つ、実際の GStreamer パイプライン + MediaMTX 設定生成器。
- **[HYDRA-UMC-VISUAL-SERVOING-API](https://github.com/JuanenRac/HYDRA-UMC-VISUAL-SERVOING-API)** — ゾーン状態を条件に承認する Position-Based Visual Servoing 補正則。カメラによる姿勢推定はまだない。
- **[HYDRA-UMC-SAFETY-ZONES](https://github.com/JuanenRac/HYDRA-UMC-SAFETY-ZONES)** — ファイルから物体位置を受け取る、ゾーン侵入・キャリブレーション鮮度・E-STOP 要求の v0 ロジック。検出器は接続されておらず、物理 E-STOP もまだ配線されていない。

*コグニティブ AI ノード(Hailo-10)*
- **[HYDRA-UMC-COGNITIVE-NODE](https://github.com/JuanenRac/HYDRA-UMC-COGNITIVE-NODE)** — Hailo-10 コグニティブパイプライン(LLM/VLA/音声オーケストレーション)の統合ハブ。
- **[HYDRA-UMC-VLA-ENGINE](https://github.com/JuanenRac/HYDRA-UMC-VLA-ENGINE)** — Vision-Language-Action モデル向けの、実際のアクショントークンのエンコード/デコードと軌道生成。
- **[HYDRA-UMC-VOICE-UI](https://github.com/JuanenRac/HYDRA-UMC-VOICE-UI)** — 確認ゲート付きの限定的な Watch リレーを備えた、実際の音声フロントエンド(VAD + 意図解析)。
- **[HYDRA-UMC-SEMANTIC-PLANNER](https://github.com/JuanenRac/HYDRA-UMC-SEMANTIC-PLANNER)** — MCU エラーコードに対する、実際のルールベースのタスク分解と意味的エラー復旧。
- **[HYDRA-UMC-DOCS-QA](https://github.com/JuanenRac/HYDRA-UMC-DOCS-QA)** — このエコシステム自身の Markdown ドキュメントに対する、標準ライブラリのみの実際の TF-IDF 文書検索。
- **[HYDRA-UMC-LOCAL-TECHNICIAN](https://github.com/JuanenRac/HYDRA-UMC-LOCAL-TECHNICIAN)** — エコシステム自身のための、ローカルでポリシーゲート付きのAIメンテナンス技術者 — 観察、診断し、修正を提案する;最上位の2つのリスクレベルは意図的にまだ実装されていない。

*オーケストレーション&スウォーム*
- **[HYDRA-UMC-ORCHESTRATOR](https://github.com/JuanenRac/HYDRA-UMC-ORCHESTRATOR)** — 実際の gRPC/Protobuf ヘルスレポート契約とミッションステートマシンを持つ統合ハブ。
- **[HYDRA-UMC-JOB-DISPATCHER](https://github.com/JuanenRac/HYDRA-UMC-JOB-DISPATCHER)** — 実際の HTTP API 上に構築された、優先度ベースの実際のジョブキュー(重複排除付き)。
- **[HYDRA-UMC-NODE-HEALING](https://github.com/JuanenRac/HYDRA-UMC-NODE-HEALING)** — リトライ/バックオフとアイデンティティ不一致検出を備えた、実際の gRPC ベースのフリートヘルスウォッチドッグ。
- **[HYDRA-UMC-PATH-PLANNER-3D](https://github.com/JuanenRac/HYDRA-UMC-PATH-PLANNER-3D)** — 実際の障害物/ワークスペース衝突検証を備えた、実際の RRT ベースの 3D 経路プランナー。
- **[HYDRA-UMC-SWARM-SYNC](https://github.com/JuanenRac/HYDRA-UMC-SWARM-SYNC)** — 複数セルの収束についてプロパティテストされた、実際の CRDT LWW-Element-Map 状態同期。

*デジタルツイン&シミュレーション*
- **[HYDRA-UMC-TWIN](https://github.com/JuanenRac/HYDRA-UMC-TWIN)** — 実際のバージョン互換性同期契約を持つ、デジタルツインエンジンの統合ハブ。
- **[HYDRA-UMC-HIL-BRIDGE](https://github.com/JuanenRac/HYDRA-UMC-HIL-BRIDGE)** — シミュレーションと実機の間にソフトウェアの衝突インターロックを備えたハードウェア・イン・ザ・ループのルーター(実機なしでテスト済み)。
- **[HYDRA-UMC-PHYSICS-REPLICA](https://github.com/JuanenRac/HYDRA-UMC-PHYSICS-REPLICA)** — 実際の URDF サブセットに対する、実際の順運動学と関節限界検証。
- **[HYDRA-UMC-SYNTHETIC-DATA-GEN](https://github.com/JuanenRac/HYDRA-UMC-SYNTHETIC-DATA-GEN)** — YOLO/COCO アノテーションのエクスポート機能を持つ、実際のプロシージャル 2D シーンジェネレーター。

*データ&分析*
- **[HYDRA-UMC-DATALAKE](https://github.com/JuanenRac/HYDRA-UMC-DATALAKE)** — 実際の取り込み/クエリ HTTP API を備えた、実際の sqlite3 ベースの時系列ストア。
- **[HYDRA-UMC-ANOMALY-DETECTOR](https://github.com/JuanenRac/HYDRA-UMC-ANOMALY-DETECTOR)** — ドリフト監視を備えた、実際の FFT + 統計ベースラインによる異常検知器。
- **[HYDRA-UMC-PRODUCTION-REPORTS](https://github.com/JuanenRac/HYDRA-UMC-PRODUCTION-REPORTS)** — DATALAKE の履歴に対する実際の OEE/稼働率計算、再現可能な CSV エクスポート付き。
- **[HYDRA-UMC-TELEMETRY-COLLECTOR](https://github.com/JuanenRac/HYDRA-UMC-TELEMETRY-COLLECTOR)** — シーケンス重複排除機能を備えた、DATALAKE への実際の CAN/WebSocket 取り込みパイプライン。

*補完ツール&エコシステム運用*
- **[HYDRA-UMC-DASHBOARD-AI](https://github.com/JuanenRac/HYDRA-UMC-DASHBOARD-AI)** — 誠実な統計フォールバックを備えた、DATALAKE/ANOMALY-DETECTOR 上のスマートサマリーと異常ハイライトパネル。
- **[HYDRA-UMC-TOOL-CLI](https://github.com/JuanenRac/HYDRA-UMC-TOOL-CLI)** — 実際の安定した終了コード契約を持つフリート CLI、HYDRA-UMC-SERVER 自身の API の本物のライブクライアント。
- **[HYDRA-UMC-WATCH](https://github.com/JuanenRac/HYDRA-UMC-WATCH)** — 触覚アラートのパターンとペアリング済みスマートフォンへの音声リレーを備えた WearOS コンパニオンアプリ(物理的なウォッチではまだ実行していない)。
- **[URTC-SMART-RACK](https://github.com/JuanenRac/URTC-SMART-RACK)** — 実際の工具 ID デコードと Smart Idle 予熱ロジックを備えた、基板搭載ラック用ファームウェア。
- **[URTC-VISION-TOOL](https://github.com/JuanenRac/URTC-VISION-TOOL)** — サーマル/RGB 検査ツールヘッド向けの、ファームウェアと実際の Python ビジョンコンパニオン。
- **[HYDRA-UMC-UPDATER](https://github.com/JuanenRac/HYDRA-UMC-UPDATER)** — このエコシステム内のすべてのリポジトリを検出・クローン・更新する、管理用デスクトップツール。
- **[HYDRA-UMC-OS-REBUILDER](https://github.com/JuanenRac/HYDRA-UMC-OS-REBUILDER)** — エコシステムの最新バージョンをプリロードした、書き込み可能なCM5イメージを構築するWindows/Linuxデスクトップツール。Raspberry Pi Imager方式の初回起動Wi-Fi/ユーザー/SSH設定を備える。
- **[HYDRA-UMC-OPS-AGENT](https://github.com/JuanenRac/HYDRA-UMC-OPS-AGENT)** — 保守インシデントコーディネーター: 低権限のエッジ役割がサニタイズされたインベントリ/ヘルスのスナップショットを収集し、コントロールプレーン役割がそれを読み取り専用でレンダリングして AI プロバイダーに診断の提案を依頼します - パッチを適用することも、何かをデプロイすることも決してありません。
- **[HYDRA-UMC-DEV-SERVER](https://github.com/JuanenRac/HYDRA-UMC-DEV-SERVER)** — 再現可能な開発ホスト（Raspberry Pi 5 / CM5）。エコシステムのソースコードを保管し、永続キューのもとで境界の明確なビルド/テストタスクを実行する。運用中の CM5 とは明確に異なる、開発専用の役割。

## 📚 ドキュメント

さらに読むには：

* **[docs/BRIDGE_TOPICS.md](docs/BRIDGE_TOPICS.md)** —— 各外部マシンブリッジ（CNC/Laser/OpenPnP/Printer3D/ROS2）がこのブローカーに対して実際に使用している、リアルで共有された `hydra/bridges/<name>/...` トピックカタログ。
* **[docs/SWARM_AND_DISCOVERY.md](docs/SWARM_AND_DISCOVERY.md)** — 提案する ACL のもとでのサーバーの `hydra/swarm/...` トピック、mDNS の告知、Home Assistant によるブリッジの検出。
* [エコシステムのセキュリティ基準](https://github.com/JuanenRac/HYDRA-UMC-DOCS/blob/main/docs/SECURITY_BASELINE.md)
* [エコシステムの脅威モデル](https://github.com/JuanenRac/HYDRA-UMC-DOCS/blob/main/docs/THREAT_MODEL.md)
* [このリポジトリの変更履歴](CHANGELOG.md)
* [このリポジトリのライセンス](LICENSE.md)

## 🤝 コントリビュートとコミュニティ

* プルリクエストの前に `HYDRA_UMC_CI=1 py -3 tools/ci_validate.py`（または `HYDRA_UMC_CI=1 python3 tools/ci_validate.py`）を実行してください。`CI_VALIDATION=PASS` と表示される必要があります。この確認に `build.sh` や `build.bat` は使わないでください。ビルドは検査ではありません。
* 8 つの README は HYDRA-UMC-DOCS の 1 つのソースから書かれます。手で編集しないでください。ソースを変更し、`tools/make_readmes.py` で書き直します。
* 実行していないことを README に書かないでください。事実であれば「シミュレーションのみ」「実機では未確認」と書きます。
* [CONTRIBUTING.md](CONTRIBUTING.md)、[行動規範](CODE_OF_CONDUCT.md)、[SECURITY.md](SECURITY.md)、[SUPPORT.md](SUPPORT.md) を参照してください。

## 👤 作者

**JuanenRac (Electro Hobby 3D)** · electrohobby3d@gmail.com

## 📜 ライセンス

GPL-3.0-or-later - [LICENSE](LICENSE).
