# Pelican Lab 0.1.3 · Windows x64 验收记录

2026-12-23 · 本机 Windows 桌面和 WebView2

## 0.1.3 糖果题独立正确性复核与回归

- 保留原版 Candy Eval `21` 数字命中口径，新增独立正确性复核引擎（`src/candy.ts`），按样本分别记录最终答案、取糖方案与最小性证明；支持逐项人工改判与恢复自动判断、历史横向对照、旧记录兼容及 CSV / JSON 完整导出，后端新增 `review_candy` 持久化更新。
- 重新执行 TypeScript、51 项 Vitest 单测（含新增 `tests/candy.test.ts` 32 项，覆盖 201,600 种六类糖果分布穷举与多类边界/合成回答回归）、12 项 Rust 离线单测（含新增 `candy_review_roundtrip`）、`cargo clippy --locked --all-targets -- -D warnings` 零警告以及 Edge Playwright 全量 UI 回归（含糖果复核、人工改判与恢复、旧记录兼容、对照与 CSV / JSON 导出、关闭自动保存不落库、深色模式与 `1280 × 828` / `960 × 650` 溢出检查），全部通过。
- 发布构建使用独立 Cargo 缓存与路径重映射，并将内置参考库 `MANIFEST` / `BINARY` 改为 `static` 消除 `codegen-units = 16` 下 `.rdata` 重复打包（便携版体积回落至 26.06 MiB、NSIS 安装包 11.18 MiB）；完成 `tools/release.ps1` 完整性与成员逐项 SHA-256 校验（确认仅 Tauri 打包类型标记 `UNK`/`NSS` 字节差、本机用户路径零泄漏）。

## 0.1.2 三栏基准更新与回归

- 新增 `Gemini 4 Neon` 代表作《金湾满载》（`src/assets/pelican-harbor-gemini4neon.svg`，`1200 × 680`，74 组 SMIL 动画，73,840 字节，含纯白画布装裱衬底），鹈鹕实验室默认切换为三栏同步对照，并补充单作品导入截断保护。
- 重新执行 TypeScript、19 项 Vitest 单测、11 项 Rust 离线单测与 Edge Playwright 全量 UI 回归（含三栏默认回放、双/三栏切换、恢复基准、盲评去敏、1280 × 828 与 960 × 650 溢出检查），全部通过。

## 0.1.1 启动回归

- 0.1.0 的桌面启动测试遗漏了资源管理器双击时可能出现的系统提示。实际错误为 `GPP64.dll` 和 `0xc0000428`。Windows 代码完整性事件 3033 记录了主进程要求 Microsoft 签名。现场 DLL 的厂商签名有效。
- 对照实验移除签名限制后，双击出现应用崩溃，Windows 错误报告指向 `GPP64.dll`，异常码为 `c0000005`。此对照版本未发布。
- 修复版只在检测到 GamePPSDK 目录时启用进程级兼容模式，保留系统既有错误处理标志，让加载错误返回调用程序。资源管理器双击后没有观察到“损坏的映像”对话框。设置、双栏动画、指纹页和中文文本输入可用。第一轮持续运行 109 秒，正常关闭的退出码为 0。Windows 仍记录扩展加载被拒绝的 3033 事件。
- 0.1.1 已重新执行 Rust、Vitest 和浏览器界面回归。下表中的三组手动回答、七次模拟站点请求及安装包目录回退来自首版验收，保留为功能基线。

## 验证范围

| 项目 | 实际执行 | 结果 |
| --- | --- | --- |
| Rust | 15 项，包括 3 项需要额外测试条件的检查 | 通过 |
| 前端 | 51 项 Vitest 检查（含 32 项糖果复核与穷举测试） | 通过 |
| UI | Edge 浏览器驱动发布前端，Tauri 通信替身，1280 × 828 与 960 × 650 | 通过 |
| 手动模式 | 真实桌面窗口粘贴三份 Dubias 公开回答，调用 SDK 后重新打开 SQLite 历史 | 共提取 686 个数字，第一候选为 claude-haiku-4.5，与样例相符 |
| API 模式 | 桌面填写回环地址、模拟密钥和模型 ID，发送 3 次指纹、3 次糖果、1 次 SVG 请求 | 7 个流式 Responses 请求成功，解析评分、3/3 命中和三栏回放均验证 |
| 四种协议 | Rust 向回环 HTTP 模拟服务发送四种请求，检查端点、认证头、输出上限。独立测试 JSON、分片的 UTF-8 流和异常结束 | 通过 |
| 密钥 | 模拟密钥检查 SQLite 配置、会话重启、地址绑定。Windows 凭据库用独立随机标识写入、读取并删除合成值 | 通过 |
| 参考库 | 实际连接 Dubias 官方源，检验清单、压缩分片、SHA-256 与本地试算。切换两个真实官方版本，重启回读，模拟损坏 | 通过 |
| SVG | 三份原作校验，桌面双栏与默认三栏回放、暂停、切换。自动化验证同一时间戳、回到开头、步进、拖动、源码与盲评复制 | 通过 |
| 窗口启动 | 在 Windows 资源管理器中直接双击 0.1.1 便携版 | 验证启动、交互和退出，详见上方记录 |
| 安装包 | 7-Zip 完整性检查，解出主 EXE 运行，核对与独立版的字节差异 | 仅 Tauri 类型标记 UNK / NSS 不同，受限目录下可用便携目录启动 |

测试用模拟服务只监听本机回环端口，结束后已关闭。它按请求返回固定回答或回放已知 SVG，因此这些结果只说明程序和解析链路可用，不代表任何真实中转站的模型表现。对照图来自发布前端的本地界面回归。

## 数据来源

- [Dubias 指纹检测源码](https://github.com/Ikaleio/dubias/tree/1768216c06124702992b2b1748c87a50a7359bbb/sdk/rust) 及其公开 [conformance 样例](https://github.com/Ikaleio/dubias/tree/1768216c06124702992b2b1748c87a50a7359bbb/sdk/conformance)。固定数量下用 SDK 断言候选、状态和概率。桌面手动回放时题目数量随机，单独检查第一候选和数量。
- 2026-12-18 官方库检测器 SHA-256 为 `fcb574e118f6ed1a5d60594284125d9fa9c69ff1dc286b7b94fd7bf162646fd2`。2026-12-17 测试旧库来自 `lmfpd-data@0.0.1797503137006`，检测器为 `a209ffa4f8b88620c884bbb3ae4494308b2a81d95996672f034413cb759ebf0f`。旧库不随发行包提供。
- [Candy Eval](https://github.com/haowang02/cpa-plugin-codex-candy-eval/tree/68e554740e11c373a9127ab5490f23f20bc28e0a) 提供糖果题及命中语义。实现不需要其 CPA 凭证管理模块。
- 三份原始 SVG 均按文件字节验证。GPT-6.3 Astra 的原件 235,299 字节，Gemini 4 Neon 的原件 73,840 字节，DeepSeek V4.1 Flash 1214 的原件 43,819 字节。基准文件位于源码的 `src/assets`。

## 复测

在源码根目录执行。默认 `npm run check` 只做本地检查。界面检查需要 Edge，或通过 `PLAYWRIGHT_CHANNEL` 指定可用的 Chromium 通道。以下附加步骤会访问公开数据源，并创建随后删除的专用测试凭据。无需真实 API Key。

```powershell
npm ci
npm run check
npm run test:ui
cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings

New-Item -ItemType Directory -Path qa/archive -Force | Out-Null
npm pack lmfpd-data@0.0.1797503137006 --ignore-scripts --pack-destination qa
tar -xf qa/lmfpd-data-0.0.1797503137006.tgz -C qa/archive package/bundle.json package/chunks
$env:DUBIAS_PREVIOUS = (Resolve-Path qa/archive/package).Path
cargo test --locked --manifest-path src-tauri/Cargo.toml -- --include-ignored
```

## 未验证项目

未调用真实收费模型、中转站或用户账号。未对所有服务商的自定义参数、所有第三方输入法及窗口扩展逐一验证。没有实际安装或卸载 NSIS 包，也没有进行其他操作系统或 macOS 的运行测试。Windows 发布物未签名。
