# 三角洲暖冬节 · 3D 交互式星河圣诞树

基于 **React 18 + Three.js（React Three Fiber / Drei / Postprocessing）+ TypeScript + Vite 5 + MediaPipe** 构建的 3D 交互式暖冬星河圣诞树工程（支持 **PC 与手机端自适应 / PWA 添加到主屏幕**）。克隆仓库即可开箱运行，内置三角洲暖冬节主题 **9 张优化图片 + 6 段通用 H.264 视频与 WebP 封面**，无需额外配置 `ffmpeg`。

> **在线体验 / 手机扫码即开**（GitHub Pages）：`https://feng-ph.github.io/warm-winter-christmas-tree/`
> （首次发布需在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**，推送 `main` 后即自动部署上线。）

![效果预览](docs/preview.png)

## 核心特性

- **82,000 颗纯粒子冷杉与 14.2 秒星河创生开场**：
  - `0.0s – 1.8s`：深空星点聚能闪烁；
  - `1.8s – 4.5s`：银河螺旋星盘与光环展开；
  - `4.5s – 10.2s`：螺旋流光自下而上织就 11 层纯粒子树冠、轮廓光带与全部挂饰，照片/视频挂卡与树底礼盒同步显现；
  - `10.2s – 11.8s`：树顶水晶星河宝珠点亮并迸发十字光学星芒；
  - `11.8s – 14.2s`：C1 连续样条运镜平滑拉远至主视觉构图。
- **高密度圣诞装饰与暖冬场景**：
  - 11 层花边状轮廓光带与灯珠、1 条香槟金极光飘带 + 4 条红金双色螺旋缎带；
  - 110 颗亮面彩球、42 颗星饰、32 个迷你礼盒、28 根拐杖糖、24 个铃铛、36 个蝴蝶结、680 盏星光彩灯与 380 个多尺度光学星芒；
  - 树底积雪底座环绕 20 个精致礼盒，天空点缀 9,000 颗星空粒子与 1,400 片 3D 飘落雪花。
- **成树后背景投影轮播**：
  - 严格等待整棵树 14.2 秒完整展示结束后再淡入播放背景视频；
  - 每播放完一条视频自动平滑交叉淡入切换下一条，竖屏视频自动使用柔焦铺底 + 羽化居中构图，避免喧宾夺主。
- **24 张树身拍立得挂卡 & 原位点击放大**：
  - 9 张图片与 6 段视频自动交错排布在 24 张悬浮拍立得卡片上，成树后启用 3 路错峰前排呼吸聚焦；
  - 点击树上任意照片或视频挂件，卡片会**在原本挂在树上的位置**沿着视线面向镜头平滑放大至约屏幕 1/10 大小（不额外弹出侧边窗口、无文件名文字遮挡）；再次点击、点击画布空白处或按 `ESC` 即可缩回原位。
- **极简收纳 UI、手机端自适应 & AI 手势交互**：
  - 默认仅在右下角保留低干扰 `⚙ 控制` 折叠胶囊按钮（支持移动端刘海屏安全区与 `100dvh` 高度适配），按 `H` 键可隐藏全部界面用于纯净录屏；
  - **移动端专项适配**：自动检测手机端并启用「流畅」画质档位（34,000 粒子 + 4,200 星空 + 650 飘雪、`HalfFloatType` Bloom 兼容缓冲、`dpr [1, 1.5]`、竖屏动态相机拉远与原位放大比例适配）；树身视频挂卡在流畅档展示 WebP 封面，仅在点击原位放大时单路解码播放，避免 iOS / 微信浏览器多路视频黑帧闪退；支持在 `⚙ 控制` 中随时切换 **画质（自动 / 流畅 / 高清）**；
  - **PWA 全屏支持**：配置相对资源路径与 `manifest.webmanifest`，支持手机浏览器“添加到主屏幕”全屏运行；
  - 支持开启 **MediaPipe 摄像头手势控制**：张开手掌散开星空、握紧拳头聚合圣诞树、移动手腕控制旋转与俯仰角度。

## 快速开始

环境要求：**Node.js 18+**（推荐 LTS）与支持 WebGL 的现代浏览器。

```bash
git clone https://github.com/Feng-PH/warm-winter-christmas-tree.git
cd warm-winter-christmas-tree
npm install
npm run dev
```

> **Windows PowerShell 提示**：如果系统执行策略拦截了 `npm`，可改用 `npm.cmd install` 与 `npm.cmd run dev`。

构建生产版本：

```bash
npm run build
npm run preview
```

## 交互控制、快捷键与 URL 参数

- **触摸 / 鼠标交互**：单指 / 左键拖拽旋转视角、双指 / 滚轮缩放、轻点树上照片/视频挂卡原位放大（再次点击或点击空白背景缩回）。
- **快捷键**：
  - `R`：从 `0s` 重播完整星河创生动画与背景视频序列
  - `Space`：开场时跳过开场；成树后切换 **散开星空 / 聚合圣诞树**
  - `H`：隐藏或显示右下角全部 HUD 按钮
  - `ESC`：将树上放大的拍立得挂卡缩回原位
- **URL 调试/录屏参数**：
  - `?skipIntro=1`：跳过 14.2 秒开场直接进入交互模式与背景视频播放
  - `?clean=1`：开局自动隐藏全部 UI 按钮
  - `?t=8.0&freeze=1`：跳转到并定格在开场时间轴第 `8.0` 秒（支持任意非负秒数）

## 自定义照片与视频素材（零代码修改）

1. **直接替换仓库内置素材目录**：
   - 将图片（`.jpg` / `.jpeg` / `.png` / `.webp` / `.avif`）放入 `public/warm-winter/images/`；
   - 将视频（`.mp4` / `.webm` / `.mov`，建议使用浏览器通用兼容的 `H.264 + yuv420p` MP4 编码）放入 `public/warm-winter/videos/`；
   - `vite.config.ts` 内置的 `photo-manifest-plugin` 会在启动和构建时自动扫描并按自然序排列，文件名以 `top.` 开头的文件会优先置顶。
2. **页面内实时导入预览**：
   - 点击右下角 `⚙ 控制` → **「导入素材」**，即可一次性多选本地图片或视频在浏览器中即时预览效果。
3. **可选的自动化转码联动（本地创作工作流）**：
   - 如果项目上一级目录存在 `../放入圣诞树视频图片素材/{图片,视频}` 且本机已安装 `ffmpeg` / `ffprobe`，Vite 会在构建与启动时优先从该目录同步素材、清除元数据并将非 H.264 视频自动转码为 `yuv420p` 写入 `public/warm-winter/`。

## 目录结构

```text
christmas-tree/
├── .github/
│   └── workflows/
│       └── deploy.yml                  # GitHub Actions 自动构建并发布 GitHub Pages
├── docs/
│   └── preview.png                     # 效果预览截图
├── public/
│   ├── manifest.webmanifest            # PWA 应用清单（支持手机添加到主屏幕）
│   └── warm-winter/
│       ├── images/                     # 9 张暖冬主题图片素材（大图自动转为 WebP）
│       ├── posters/                    # 6 张视频首帧 WebP 封面（供流畅/移动端挂卡展示）
│       └── videos/                     # 6 段 H.264 视频素材（兼作原位点击播放与背景投影）
├── src/
│   ├── components/
│   │   ├── CameraDirector.tsx         # 14.2s 样条运镜、自动旋转与镜头控制
│   │   ├── CosmicBackdrop.tsx         # 9,000 星空背景与 1,400 3D 飘雪
│   │   ├── CosmicGenesisFX.tsx        # 原点光球、银河盘、11 层轮廓光带与 5 条飘带/缎带
│   │   ├── GestureController.tsx      # MediaPipe 摄像头手势识别控制器
│   │   ├── OpticalFlares.tsx          # 380 个多尺度光学十字星芒
│   │   ├── PhotoOrnaments.tsx         # 24 张动态图片/视频挂卡、呼吸聚焦与原位放大
│   │   ├── TopStar.tsx                # 树顶水晶星河宝珠与星芒特效
│   │   ├── TreeDecorations.tsx        # 彩灯、彩球/星饰/糖果拐杖/铃铛/蝴蝶结与树底雪堆礼盒
│   │   ├── TreeFoliage.tsx            # 82,000 粒子 11 层纯粒子冷杉树体
│   │   └── WarmWinterVideoBackdrop.tsx# 成树后全屏柔化背景视频轮播投影着色器
│   ├── config/
│   │   └── treeConfig.ts              # 树体几何参数、色板与 14.2s 动画时间轴指标
│   ├── App.tsx                        # 主场景组装、快捷键、URL 参数与折叠控制面板
│   ├── main.tsx
│   └── vite-env.d.ts
├── index.html
├── package.json
├── vite.config.ts                     # Vite 配置与零配置媒体自动扫描/转码插件
└── LICENSE
```

## 致谢与版权说明

- 开源创意参考：[moleculemmeng020425/christmas-tree](https://github.com/moleculemmeng020425/christmas-tree)
- 本项目源代码基于 **MIT License** 开源，详见 [LICENSE](LICENSE)。
- 仓库 `public/warm-winter/` 目录中附带的游戏角色与二创图片/视频素材仅用于本项目互动效果演示，其原作品及角色版权归原版权方所有，请勿将相关二创素材直接用于商业用途。
