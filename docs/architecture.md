# 项目结构

- `src/app/`：应用启动、资源加载阶段和各业务模块的组装。
- `src/engine/`：渲染器、场景、灯光、相机、帧循环及共享资源加载器。
- `src/features/`：角色、导航、家具交互、表情、天气、音频、海报、自主生活和存档。
- `src/ui/`：HUD、设置菜单与独立加载界面。
- `src/styles/`：全局变量、基础样式和界面布局；功能样式与功能模块相邻。
- `src/shared/`：资源目录、配置和共用 DOM 工具。
- `public/`：模型、纹理、图片、音频、布局数据和许可证。
- `tests/e2e/`：交互、存档及部署路径回归检查。
- `scripts/`：资源完整性检查和发布包生成。

应用入口 `main.js` 调用 `app/bootstrap.js`。应用层组装 Three.js 基础设施与功能模块，UI 通过注入的游戏接口操作功能，不另建场景或渲染循环。

资源路径集中在 `src/shared/assets.json`，统一通过 `asset-urls.js` 按部署根路径解析。GLB 通过相对 URI 引用 `public/assets/textures/` 中的纹理。

Three.js 固定为原版使用的 0.187.0。对外版本为 minive room v1，软件版本为 1.0.0。模型几何、纹理内容、灯光参数和存档命名空间保持不变。角色继续使用已确认的走路、独立阅读和睡眠姿势。

`dist/`、`node_modules/`、`artifacts/` 和 `release/` 是生成目录，不提交到 Git。维护改动只发生在源码和公共资源中。

KTX2 解码器使用锁定的 Three.js 依赖，在构建时输出到 `dist/decoders/basis/`；无需在源码中重复保存同一份 JS/WASM。

Git 保存和恢复流程见 [版本管理](version-control.md)。

浏览器存档键名中的 `v22` 是历史命名，继续保留以兼容已有设置和本地曲库，不代表当前产品版本。
