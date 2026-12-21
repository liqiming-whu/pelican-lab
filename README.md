# Pelican Lab · 鹈鹕实验室

Windows x64 本地桌面软件 · [下载 v0.1.1](https://github.com/liqiming-whu/pelican-lab/releases/tag/v0.1.1) · [最新版本](https://github.com/liqiming-whu/pelican-lab/releases/latest)

用 Dubias 比对模型数字指纹，跑糖果题，或把多份鹈鹕骑车 SVG 动画放在同一时间轴上看。手动模式可离线使用。API 模式直接请求用户填写的服务地址，无需配置反代、CPA 或本地 HTTP 服务。

[直接下载免安装 EXE](https://github.com/liqiming-whu/pelican-lab/releases/download/v0.1.1/Pelican-Lab-0.1.1-x64-Portable.exe)　·　[便携 ZIP（带使用说明）](https://github.com/liqiming-whu/pelican-lab/releases/download/v0.1.1/Pelican-Lab-0.1.1-x64-Portable.zip)　·　[当前用户安装包](https://github.com/liqiming-whu/pelican-lab/releases/download/v0.1.1/Pelican-Lab-0.1.1-x64-Setup.exe)　·　[SHA-256](https://github.com/liqiming-whu/pelican-lab/releases/download/v0.1.1/SHA256SUMS.txt)

![工作台](docs/workspace.png)

## 0.1.1 启动兼容性修复

如果 0.1.0 在 Windows 上出现与 `GPP64.dll` 有关的“损坏的映像”或 `0xc0000428` 提示，退出旧程序后直接打开同目录的 0.1.1 便携版。无需重装软件或修改 GamePP。保留旁边的 `PelicanLab-data` 即可继续使用已有数据。

## 打开软件

- **免安装试用**　把 `Pelican-Lab-0.1.1-x64-Portable.exe` 放在可写的独立文件夹里双击。也可完整解压同名 ZIP 后启动。文件名末尾的 `-Portable` 决定数据存放方式，请保留。
- **安装使用**　运行 `Pelican-Lab-0.1.1-x64-Setup.exe`。安装范围是当前 Windows 用户。
- **运行环境**　Windows 10/11 x64 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。在缺少运行时的机器上先安装它。运行发布版不需要安装开发工具。
- **版本切换**　先退出正在运行的 Pelican Lab，再启动另一个版本。同一时间只打开一个应用实例。
- **校验**　当前发布未做 Authenticode 代码签名。在 PowerShell 里用 `Get-FileHash -Algorithm SHA256 -LiteralPath '文件路径'` 与同一版本发布页的 `SHA256SUMS.txt` 核对。

## 第一次检测

### 不用 Key 测指纹

1. 进入 **模型指纹 → 手动检测**。可以填写声明型号，便于回看。
2. 复制第一道题，在待测模型的新对话中原样发送。题目语言和数字数量由 Dubias 随机生成，请勿翻译、删改提示词或调用随机数工具。
3. 把完整回答粘回同一题。用相同模型、相同推理强度在新对话里分别做完另两题。
4. 点击 **分析指纹**。只要有合格样本，普通模式就可以给出候选排名。严格模式要求三组都有效。

每题要求 292–332 个整数，取值范围为 1–355。软件使用 Dubias SDK 提取有效数字，数量至少达到目标的 55%（向上取整），且不少于 80 个。只有三组有效样本且检测器校准可用时，才会显示库内置信度。异常序列可能无法排名。

**解读结果时请留意**，排名范围限于当前参考库。即使首选置信度很高，真实模型也有可能没有被收录。渠道别名、采样参数、工具调用和动态路由都会影响判断。建议分几轮测试，并结合推理结果、原始回答和人工观察。

### 用 API Key 检测中转站

1. 在 **连接管理 → 新建连接** 填名称、协议、地址、API Key 和上游模型 ID。一个连接可以配置多个模型，或为同一模型设不同推理强度。
2. 选填输出上限，选择是否流式返回。保存配置时不发请求。**测试连接** 会让该模型简短回复一次，可能计费。
3. 到任一测试页选择 **API 直连** 或 **API 生成**，勾选需要的模型。一次会按顺序逐个发请求。点击前先看预计请求数。
4. 数字指纹每轮 3 个独立请求，每个配置可选 1、2、3、4、5 或 10 轮。各模型在同一轮使用相同的题目，下一轮换题。糖果题可重复 1–10 次，动画每个配置请求 1 次。

| 接口类型 | 示例 Base URL | 路径 |
| --- | --- | --- |
| OpenAI Responses | `https://example.com/v1` | `/responses` |
| OpenAI Chat Completions | `https://example.com/v1` | `/chat/completions` |
| Anthropic Messages | `https://example.com/v1` | `/messages` |
| Google Gemini | `https://example.com/v1beta` | `/models/{model}:generateContent` 或流式路径 |

也可以填与所选协议一致的完整端点。远程地址使用 HTTPS，本机 localhost、127.0.0.1、[::1] 可用 HTTP。地址中不要放密钥或查询参数。若中转站不接受某种推理强度或流式参数，先改为默认强度、非流式，再核对上游支持情况。

指纹请求最多等待 180 秒，糖果和动画为 600 秒，测试连接为 60 秒。停止操作会中止本地等待和后续请求，已发出的请求是否计费由上游决定。遇到 HTTP 400、401、403、404、422、429 时，跳过同一模型配置剩余的请求。

### 糖果题

沿用 [Candy Eval 原版题目和规则](https://github.com/haowang02/cpa-plugin-codex-candy-eval/blob/68e554740e11c373a9127ab5490f23f20bc28e0a/internal/plugin/candy.go)。回答中出现前后都不紧邻阿拉伯数字的 **21** 即命中。推理过程提到 21 也可能命中，建议展开原文复核。失败请求不计入命中率。

## 鹈鹕实验室

![动画对照](docs/compare.png)

**提示词与生成** 提供经典鹈鹕、海风正好、机械工程师的鹈鹕、雨夜送信、鹈鹕双人自行车、骑车杂技演员、发条鹈鹕和迟到的鹈鹕。可以编辑、附加统一输出约束、另存或直接复制。经典题默认保留简短原文。海风正好是按参考画面设计的新变体，无法保证与原作生成条件相同。

**导入 SVG** 支持拖入文件、选择文件或粘贴含 SVG 的代码块，单份上限 4 MiB。请优先使用独立 SVG、SMIL 或内联 CSS。独立沙箱禁用脚本和外部资源。应用拒绝外链、位图、HTML 嵌套、事件处理器等不支持的内容。特殊字体、复杂滤镜和交互式动画可能与原环境表现不同。

**人工对照** 默认展示两份用户提供的基准。每栏可以切换作品、查看和复制源码或导出文件。导入第三份后可以三栏同步播放。共享时间按秒计，保留各作品自身节奏。支持换位、大图、调速、回到开头、拖动暂停和前进 1/30 秒。这里只让人看画面，不自动打分。

| 基准标签 | 作品 | 原始画幅 |
| --- | --- | --- |
| GPT-6.3 Astra | 海风正好 | 1200 × 900 |
| DeepSeek V4.1 Flash 1214 | 落日栈道 | 1200 × 720 |

**复制评价材料** 可只复制评价词，也可连同当前画面的源码一起复制或导出 Markdown。隐藏标签会移除标题、描述、注释和元数据，图形中仍可能有署名。请检查后自行交给其他 LLM。应用不会主动把作品交给第三方评价。

## 数据与隐私

- 默认只在本地分析，无遥测。主动使用 API 会将提示词和密钥发往所选地址。请只使用可信的服务，测试前确认费用。
- API Key 默认仅在本次进程有效。可选 Windows 凭据管理器保存。更换地址或协议时需要重新输入 Key。密钥不会写进连接配置或导出记录。移动便携目录不会迁移系统凭据。
- **设置 → 数据与隐私** 显示实际数据目录。安装版默认在 `%LOCALAPPDATA%\io.venuslee.pelicanlab`。首次创建用户目录遇到权限限制、且没有既有数据库时，程序会尝试改用 EXE 同级的 `PelicanLab-data` 并提示。便携版默认使用该同级目录，也可加 `--portable` 参数或在程序旁放置 `PelicanLab.portable` 标记文件。
- 本地历史包含模型名称、提示词、回答和统计信息，存于 `pelican.sqlite3`，未加密。参考库保存在 `dubias`，界面偏好和自定义提示词保存在 WebView 本地存储中。关闭自动保存后，新检测仅在本次界面中保留，主动导入的 SVG 仍会写入作品库。
- 退出程序后再备份或迁移整个数据目录。分享软件时只发送原始 EXE 或发行包，切勿打包自己的数据目录。删除作品对应的历史记录会同步移出作品库，外部原文件不受影响。
- **检测历史** 可按项目或关键词筛选、选择 2–4 条记录对照、导出 CSV 或单条完整 JSON。选择 2–3 条有效动画记录可同步播放。旧指纹可以用当前库重新分析，自动保存开启时另存一条记录。
- Windows 检测到当前用户的 GamePPSDK 目录时，会在本程序内启用兼容模式，状态可在设置中查看。该模式使用 [Windows 进程签名策略](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-process_mitigation_binary_signature_policy) 限制主进程加载的外部 DLL，并按 [Microsoft 对加载错误的处理建议](https://learn.microsoft.com/en-us/windows/win32/api/errhandlingapi/nf-errhandlingapi-seterrormode) 避免系统提示阻塞启动。窗口内的第三方扩展可能不可用，Windows 代码完整性日志仍可能记录 3033 事件。应用自身初始化失败时仍会明确提示。程序不会修改其他软件或 Windows 的全局策略。

## Dubias 官方库

内置 [Dubias](https://github.com/Ikaleio/dubias/tree/1768216c06124702992b2b1748c87a50a7359bbb) 的 2026-12-18 发布数据，共 84 个模型、16 个家族、4,069 条参考回答。使用 Rust SDK `lmfpd 0.4.0`。本版不提供自建指纹库、模型入库和重训。

在 **参考库** 中手动检查、下载或切换本地版本。默认不自动联网。可在设置中选择启动时检查或自动安装兼容版本，自动检查至少间隔 24 小时。可用 [官方数据源](https://lm.ikale.io/data/bundle.json) 或 JSDMirror 镜像。下载时检查格式、分片总长度、解压上限、SHA-256、检测器与模型清单的一致性，并用固定样本试算。通过后才切换，旧版本仍可选择。手动回退会将自动安装改为只检查。

## 开发与复测

项目使用 Tauri 2、Rust、React、TypeScript、Vite 与 SQLite。Windows 构建机需要 Node.js、npm、Rust MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。命令在项目根目录运行。

```powershell
npm ci
npm run check
npm run test:ui
npm run desktop
```

`npm run desktop` 启动开发版。退出后运行 `npm run package` 生成 Windows NSIS 安装包，再运行 `./tools/release.ps1` 生成便携版、ZIP 和校验清单。发布脚本使用 PowerShell 7 和 7-Zip。仅开发测试会使用本机 Vite 服务。发布版不启动任何 HTTP 服务。

在公开发布前，建议将 Cargo 的依赖缓存和构建产物放在不含个人信息的独立路径中，并核对压缩包的文件清单。不要从日常使用的便携目录直接打包。

[验收记录与复现实验](docs/verification.md) 解释了离线测试、真实桌面验证和未覆盖的范围。第三方授权见 [licenses](licenses)。基准动画来自用户提供的文件，模型名称仅沿用用户的基准标签。
