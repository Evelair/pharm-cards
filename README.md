# 药理抽卡（公开 App 壳）

这个仓库只放抽卡页面的程序，**不包含题库**。题库在电脑上录入，导出 `data.json` 后手动导入手机。

## 手机上使用

1. 用安卓 Chrome 打开本仓库的 GitHub Pages 地址。
2. 点右上角“导入”，选择电脑导出的 `data.json`（微信文件传输、网盘、数据线均可）。
3. 浏览器菜单选“安装应用 / 添加到主屏幕”；第一次联网打开后，App 壳会缓存，断网也能打开。
4. 更新题库：电脑上重新构建、导出新的 `data.json`，手机上再次“导入”，会先显示差异再确认。

注意：公开站点上没有 `data.json`，所以“更新”按钮会提示检查失败；请用“导入”选择文件。以后如果有了私有 HTTPS 题库地址，再启用自动更新。

## 本地预览

```powershell
python -m http.server 8767 --directory site
```

打开 `http://127.0.0.1:8767/`。Service Worker 只在 `localhost` 或 HTTPS 下注册，局域网 HTTP 地址不能安装/离线。

## 目录

```text
site/
├─ index.html
├─ app.js
├─ style.css
├─ manifest.webmanifest
├─ sw.js
├─ icons/
├─ .nojekyll
└─ README.md
```

## 不放入这里的东西

- `data.json` / `version.json`：题库内容
- `content/`、`editor/`、`scripts/`：录入器和题库源文件

App 的源文件在本地 `pharm-cards/` 项目里，本仓库只发布构建后的 App 壳。
