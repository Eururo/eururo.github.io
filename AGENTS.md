# MINIVE 网页工程

- 保留 minive room v1 已确认的外观、独立坐姿／睡姿以及现有浏览器存档键名。
- 业务代码按功能放在 `src/features/`；Three.js 初始化在 `src/engine/`。
- 公共资源放在 `public/`，业务代码通过 `src/shared/asset-urls.js` 取得地址。
- GLB 外部纹理 URI 必须可解析，大小写应与实际文件名一致。
- 修改源码，不手工修改 `dist/`；不得把模型制作工程和历史备份放入网页部署目录。
- 使用 `npm run lint`、`npm run check:assets`、`npm run build`、`npm test` 核查。
- 使用 Prettier 格式化代码；不要改动其他仓库或删除已有备份。
- 用户要求保存时用本仓库 Git 提交；未经要求不推送或发布线上。
- 重要保存添加新标签；恢复前保留当前工作和唯一保护标签，不覆盖已有备份或标签。
- 保存与恢复遵循 `docs/version-control.md`，只操作本游戏仓库，不影响资讯网站。
