# 第三方组件与来源

Markit 使用 [MIT 许可证](../LICENSE)。本页记录第三方组件的来源、许可证和署名要求；各组件的完整条款见其随附的许可证文件。

## 图标与素材

应用图标源自 Markit 早期 macOS 原型素材：

- `resources/icon.png` 与 `resources/icons/256x256.png` 为 256×256 PNG，SHA-256 为 `2958645e18020083f8ec0f64aa65481373bef53ebd6ab7fddb1e84ef75497f4b`。
- `resources/icon.ico` 封装该图标的 16、32、64、128、256 像素 PNG。
- Tauri 桌面端多尺寸图标保存在 `apps/desktop/src-tauri/icons/`。

## 组件索引

JavaScript 精确版本见 `package-lock.json`，Rust 精确版本见 `apps/desktop/src-tauri/Cargo.lock`。以下列出主要组件，完整 npm 依赖记录由下节命令生成。

| 组件 | 声明的许可证 |
| --- | --- |
| Tauri | MIT OR Apache-2.0 |
| React、React DOM | MIT |
| CodeMirror 6、Lezer | MIT |
| markdown-it、markdown-it-footnote | MIT |
| KaTeX | MIT；保留分发文件中的字体说明 |
| html-to-image | MIT |
| citeproc | 本项目选用 CPAL 1.0，详见下文 |
| fflate | MIT |
| lucide-react | ISC；保留包内图标来源说明 |

## 生成 npm 依赖记录

```sh
npm ci
npm run notices
```

`scripts/notices.mjs` 读取锁文件与已安装依赖，收集 `LICENSE*`、`LICENCE*`、`COPYING*`、`NOTICE*` 等文件，生成：

- `resources/THIRD_PARTY_LICENSES.txt`
- `resources/THIRD_PARTY_DEPENDENCIES.json`

记录包含包名、版本、许可证声明和来源；未声明许可证的条目标记为待核实。该命令覆盖 npm 依赖，Rust 依赖信息由 Cargo 元数据及各 crate 的许可证提供。

## citeproc-js

Markit Citations 使用 `citeproc@2.4.63`，Copyright (c) 2009–2019 Frank Bennett，选用 **CPAL 1.0** 分发。

npm 元数据声明 `CPAL-1.0 OR AGPL-1.0`，包内 `LICENSE`、源码注释及上游 Exhibit A 声明 CPAL 1 或更高版本、或 AGPL 3 或更高版本。来源记录同时保存这两种表述和本项目选用的许可。接收者保有原始双重许可中的选择。

完整 CPAL、AGPLv3、原始 LICENSE 和 Exhibit B 署名保存在 `resources/native-licenses/citeproc-2.4.63-*`。CPAL 第 14 条和 Exhibit B 要求在 Larger Work 启动或开始会话时显著展示以下信息，并保留足够时间供用户阅读：

```text
(c) Frank Bennett
citeproc-js implements the Citation Style Language
https://citationstyles.org/
```

受许可源码见 [`resources/source-archives/citeproc-js-73bc1b44bc7d54d0bfec4e070fd27f5efe024ff9.tar.gz`](source-archives/citeproc-js-73bc1b44bc7d54d0bfec4e070fd27f5efe024ff9.tar.gz)，亦可从[固定上游提交](https://github.com/Juris-M/citeproc-js/tree/73bc1b44bc7d54d0bfec4e070fd27f5efe024ff9) 获取。归档包含 930 个上游文件及构建脚本，其中 `citeproc_commonjs.js` 与安装的运行库逐字节一致。

上游源码保持原样，插件构建通过 esbuild 合并运行库。初始集成日期为 2026-09-07，适配代码位于 `plugins/citations`。分发时遵守 CPAL 对 Covered Code 的源码通知、修改说明、署名和分发条件；来源记录通过 SHA-256 校验源码归档、许可证及本地运行库。
