# 提示詞筆記

個人使用的繁體中文提示詞庫。可以新增、編輯、刪除提示詞，依標籤篩選、收藏常用項目、搜尋標題與內容，以及一鍵複製全文。

在「GitHub 紀錄」貼入儲存庫網址，即可保存及修改標題、網址、用途與備註。編輯時可從 GitHub 帶入儲存庫名稱和 Star 數，清單也能隨時重新查詢。查詢只支援公開儲存庫，並會將擁有者與儲存庫名稱傳給 GitHub。Star 數保留在目前頁面，重新載入後可再次查詢。

## 部署到 GitHub Pages

1. 建立一個 GitHub 儲存庫，把本資料夾**內的檔案**放到儲存庫根目錄，保留 `vendor/` 目錄與 `.nojekyll`。
2. 在儲存庫的 **Settings → Pages → Build and deployment**，選擇 **Deploy from a branch**。
3. 選擇 `main` 與 `/ (root)`，按 **Save**。部署完成後，以 Pages 設定頁顯示的網址開啟。

## 本機試用

若電腦已安裝 Python，在本資料夾開啟終端機，執行 `python -m http.server 8000 --bind 127.0.0.1`，再開啟 [本機網頁](http://127.0.0.1:8000/)。

## 資料與備份

- 網頁使用隨專案附上的 sql.js 1.17.0，在瀏覽器以 WebAssembly 執行 SQLite。每次寫入後，SQLite 資料庫檔案會儲存在該網站的 IndexedDB。
- 每個瀏覽器設定檔與網站網址各自保存資料。換裝置、換網站網址或清除網站資料前，可按「匯出 SQLite」備份。
- SQLite 備份包含提示詞與 GitHub 紀錄。「匯入備份」驗證後會在確認時取代目前全部資料。舊版備份只有提示詞，匯入時會顯示 GitHub 紀錄為零筆。
- GitHub Pages 只需要網頁原始檔。個人 `.sqlite` 備份請保存在自己的裝置上。

部署步驟可參考 [GitHub Pages 官方文件](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
