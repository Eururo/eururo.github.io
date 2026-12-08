# MINIVE小屋 · V22 静态发布包

这是已确认采用的 V22 游戏成品，包含走路、坐姿阅读、平躺睡觉、表情、天气、音频、海报和浏览器本地存档。不包含已停止采用的连续动作实验。

本目录可以直接部署为静态网站，无需 Node/Python 后端、数据库或 Blender。所有运行资源均已包含，不依赖外部字体或 JavaScript CDN。

## 目录结构

```text
minive-room-v22/
├─ index.html                 网站入口
├─ game-v15.js                已打包的游戏代码（实际游戏版本为 V22）
├─ loading-screen.js          加载界面
├─ *.css                      游戏及加载界面样式
├─ pose_fit_layout.json       姿势布局
├─ room_bed_cleanup_v19_meta.json  场景布局和交互数据
├─ assets/
│  ├─ runtime-v15/            模型和共享压缩贴图
│  ├─ expressions/            表情贴图
│  ├─ environments/hills-v2/  五套窗外背景
│  ├─ music/                 播放列表和测试 MP3
│  └─ ui/                    表情图标、加载角色图
├─ vendor/                   纹理解码器及 Three.js 许可证
├─ licenses/                 其他第三方许可证
├─ .nojekyll                 GitHub Pages 静态发布标记
├─ .gitattributes            发布仓库按真实文件保存，不使用 LFS 指针
├─ release-manifest.json     文件大小及 SHA256 校验清单
└─ README.md                 本说明
```

保留了游戏原有资源路径。文件名里的旧版本数字是资源批次，不代表这是旧游戏，请勿自行重命名模型、贴图、脚本或文件夹。

## 用 GitHub Pages 发布

1. 在 GitHub 新建一个独立的公开仓库，例如 `minive-room`。使用 GitHub 免费方案时，Pages 发布仓库应为公开仓库。
2. 解压 `MINIVE-room-v22-static.zip`，将解压得到的全部文件和文件夹上传到仓库根目录。`index.html` 应与 `assets/`、`vendor/` 并列，不能再多套一层目录。
3. 确认 `.nojekyll` 和 `.gitattributes` 也一并上传。这里提供的模型和贴图都是真实文件；不要复制原游戏工作仓库的 `.git` 或 LFS 配置。
4. 打开仓库 **Settings → Pages**，选择 **Deploy from a branch → main → /(root)**，点击 **Save**。
5. 等待部署完成，通过 Pages 设置页中的 **Visit site** 打开网站。

压缩包用于传输和解压；不要只把 ZIP 文件本身上传到仓库，期待 Pages 自动解压运行。

更新时，以新的发布包替换该发布仓库内的文件，再提交即可。此发布仓库与本地完整制作工程、历史备份及资讯网站保持独立。

官方说明：
- https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
- https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-git-large-file-storage

## 其他静态托管平台

将本目录作为网站发布目录，不需要安装依赖或运行构建命令。若平台必须填写构建设置：构建命令留空，发布目录选择本目录；发布仓库根目录就是本目录时选择 `.`。

网站可部署在域名根目录，也可放在 `/minive-room/` 这样的项目子目录。HTML、JavaScript、WASM、GLB、KTX2、WebP、JSON、MP3 必须按正常静态文件返回，不能把资源请求统一重写成 `index.html`。平台可自行启用 HTTP 压缩，不需要预压缩的 `.br` 或 `.gz` 副本。

## 本地预览

请通过 HTTP 服务预览，不要直接双击 `index.html`。例如在本目录打开终端，安装了 Python 的电脑可以运行：

```sh
python -m http.server 8080
```

然后打开 `http://localhost:8080/`。也可以使用 VS Code 的 Live Server。这只是本地静态预览方式，正式部署不需要 Python。

## 存档、音乐与图片

- 设置、角色状态等保存在当前浏览器的 localStorage；自选 MP3、海报图片等保存在 IndexedDB。
- 不同浏览器、设备、域名或端口之间不会自动同步。本地预览存档不会自动迁移到正式网址；清理网站数据可能清除本地存档。
- 自选 MP3 和图片不会上传给其他访问者。要让所有访问者看到同样的预设资源，需要修改发布文件并重新发布。
- 环境音和音乐可能需要先点击页面或播放按钮，才能开始播放。
- 默认测试曲位于 `assets/music/window-melody-demo.mp3`。可替换该文件，或修改同目录 `playlist.json` 增加曲目；`src` 使用相对网站根目录的路径，例如 `./assets/music/song.mp3`。

## 发布前确认

打开网站后检查：角色和房间显示、走路、阅读、睡觉、天气、表情、唱片机，以及刷新后本地设置是否恢复。文件清单见 `release-manifest.json`。

本包保留必要的第三方许可证。角色、美术和音频等内容的使用范围仍以相应权利人的授权为准。
