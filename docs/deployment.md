# 部署

## GitHub Pages

推送重构后的代码前，先将仓库 **Settings → Pages → Source** 改为 **GitHub Actions**。源码入口需要构建，不能继续按分支根目录直接发布。

工作流会安装锁定依赖，检查代码、资源和交互，再将 `dist/` 发布到 Pages。保留现有域名即可沿用当前浏览器存档。

## 手动发布

```sh
npm ci
npm run build
```

将 `dist/` 内部文件作为网站根目录上传。`npm run package` 也会生成 `release/minive-room-v1.zip`。

构建默认使用相对路径，可部署在域名根目录或项目子目录。托管平台应返回实际的 JS、CSS、WASM、GLB 和纹理文件，不要把资源请求重写为 HTML。

## 核查

```sh
npm run lint
npm run check:assets
npm test
```

本地测试使用 Chrome；CI 自动安装 Playwright Chromium。测试截图与报告位于 `artifacts/`，不进入网站。
