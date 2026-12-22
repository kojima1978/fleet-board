# FleetFlow NFC・QR Bridge

Windows上でNFC・QRの読取とレシート印刷を中継します。通常の端末導入と障害対応は、プロジェクト直下のREADMEを参照してください。

- [本番サーバーと共用端末の構成](../README.md#サーバーと共用端末を分けて使う場合)
- [利用端末の初回セットアップ](../README.md#利用端末の初回セットアップ)
- [機器に接続できないとき](../README.md#nfcqr連携ソフトに接続できないと表示される)

## ビルド（Docker）

プロジェクト直下で実行すると、`nfc-bridge/dist/FleetFlow.NfcBridge.exe` が生成されます。

```powershell
docker compose --profile tools run --rm nfc-bridge-build
```

ビルド済みのBridgeをWindowsへ導入するには、プロジェクト直下から `nfc-bridge\FleetFlow NFC-QR Install.cmd` を実行します。

## Windowsへインストール

手動でオプションを指定するときは、プロジェクト直下のPowerShellで `install.ps1` を実行します。機器側のドライバーと通信設定は、[NFCリーダー](../README.md#共用端末でnfcを使う場合)、[QK30-U](../README.md#3-qk30-uとfleetflowの連携ソフトを設定する)、[TM-T88VI](../README.md#2-tm-t88viを入口のwindows端末に登録する) の手順を参照してください。

```powershell
powershell -ExecutionPolicy Bypass -File .\nfc-bridge\install.ps1
```

QK30-Uを自動検出できない場合や複数接続する場合は、`-QrComPort COM3` のように実機のCOM番号を指定します。通信速度を変更した場合は、`-QrBaudRate 115200` のように実機の速度を指定します。本番URLを手動で許可する例は次のとおりです。

```powershell
powershell -ExecutionPolicy Bypass -File .\nfc-bridge\install.ps1 -AllowedOrigins 'https://192.168.1.20:8443' -QrComPort COM3
```

管理ファイルは `%LOCALAPPDATA%\FleetFlow\NfcBridge` に保存します。起動・再起動の履歴は `nfc-bridge-launch.log` に記録されます。手動で再接続する場合は `FleetFlow NFC-QR Restart.cmd` を、削除する場合は `FleetFlow NFC-QR Uninstall.cmd` を実行します。再セットアップ時には、旧版が登録したカスタムURLやショートカットも整理します。

## 動作確認

Bridgeは `127.0.0.1:17831` で待ち受け、許可したOriginだけに読取結果を返します。状態の確認項目は [機器に接続できないとき](../README.md#nfcqr連携ソフトに接続できないと表示される) を参照してください。

監視用ランチャーはBridgeが停止すると5秒ごとの確認で再起動します。NFCはPC/SCのリーダー一覧、QRはQK30-UのUSB識別子（VID/PID）を監視します。USBを挿し直すと通常は数秒で再接続します。QK30-UがWindowsに認識されてもシリアル接続だけが戻らない場合は、連続した再接続失敗を検出してBridgeを再起動します。USBを外したままの場合は待機します。自動検出を使っている場合、差込口を変更してCOM番号が変わっても追従します。
