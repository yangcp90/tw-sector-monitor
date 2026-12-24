# 台美股產業相對強弱監控台 (TW / US Sector RS Monitor)

互動式波段產業輪動監控網頁，支援手機與電腦瀏覽，涵蓋 **台股 43 組細分次族群** 與 **美股 34 組核心聚落**，自由拖拉近 3 年還原權息時間軸，即時比較各族群與基準指數（`0050` / `TAIEX` / `OTC` / `SOX` / `QQQ` / `SPY`）的相對強弱（Alpha）。

---

## 一、部署到手機隨時看（GitHub Pages ＋ 每日收盤自動更新，免費）

專案已內建 `.github/workflows/deploy-pages.yml`，只需 3 步就能擁有專屬手機網址，而且 **週一至週五台股 14:20、美股 05:45 自動更新**：

1. 在 GitHub 建立一個新的 Repository（例如 `tw-sector-monitor`，選擇 **Public** 才能免費使用 GitHub Pages）。
2. 在本機終端機把這個資料夾推上 GitHub：
   ```bash
   cd "/Users/candace/Desktop/Crypto day trade/tw-sector-monitor"
   git remote add origin https://github.com/<你的帳號>/tw-sector-monitor.git
   git push -u origin main
   ```
3. 打開 GitHub Repo → **Settings** → **Pages** → **Build and deployment** → Source 選擇 **GitHub Actions**。
4. 等待約 1–2 分鐘（可在 **Actions** 分頁查看進度），即可打開你的專屬網址：
   `https://<你的帳號>.github.io/tw-sector-monitor/`

### 手機「加入主畫面」當 App 用
- **iPhone (Safari)**：打開網址 → 點底部「分享」按鈕 → 點「加入主畫面」。
- **Android (Chrome)**：打開網址 → 點右上角選單 → 點「加到主畫面 / 安裝應用程式」。

### 如何在手機上調整族群或手動強制更新？
- **調整族群清單**：直接在 GitHub 網頁版開啟 `config/sectors.json` 編輯並 Commit，會自動重新抓取資料並更新網頁。
- **手動立即更新**：到 GitHub Repo 的 **Actions** 分頁 → 點 `Update Market Data & Deploy to GitHub Pages` → 按 **Run workflow**。

---

## 二、本機啟動（零外部套件依賴，只需內建 Python 3）

```bash
cd "/Users/candace/Desktop/Crypto day trade/tw-sector-monitor"
python3 server.py
```

打開瀏覽器前往：`http://127.0.0.1:8765`（本機版支援右上角直接按 `⚙ 族群管理` 與 `↻ 更新資料`）。

---

## 三、專案結構

- `config/sectors.json`：台股 43 類 + 美股 34 類細分族群與 Key Players 設定檔
- `scripts/fetch_data.py`：零依賴 Python 平行抓資料腳本（Yahoo Finance 還原權息 + FinMind 官方櫃買指數）
- `.github/workflows/deploy-pages.yml`：GitHub Pages 自動部署與每日雙市場盤後排程
- `server.py`：本機網頁伺服器與線上更新／設定 API
- `public/`：純靜態響應式前端（React 18 + ECharts 5，支援桌面與手機觸控操作）
