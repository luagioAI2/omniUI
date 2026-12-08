<div align="center">

# OmniUI

**一套 TypeScript 树，四端用原生控件渲染。**

不写声明式 UI，不写 CSS，不写分平台界面代码。

[English](./README.md) · [架构](./docs/architecture.md) · [元素参考](./docs/element-reference.md) · [实现渲染器](./docs/writing-a-renderer.md)

</div>

---

<table>
  <tr>
    <td align="center"><img src="./docs/screenshot-login.png" width="240" alt="登录" /><br /><sub>登录</sub></td>
    <td align="center"><img src="./docs/screenshot-hall.png" width="240" alt="大厅" /><br /><sub>大厅 · 虚拟列表</sub></td>
    <td align="center"><img src="./docs/screenshot-create.png" width="240" alt="创作" /><br /><sub>创作 · 空状态</sub></td>
  </tr>
</table>

<p align="center"><sub><a href="./examples/mall">示例商城</a> —— 一套 TypeScript，<strong>零个像素字面量</strong>。</sub></p>

## 它解决什么问题

你有一个 App 要跑 Android、iOS、鸿蒙和 Web。现有跨端 UI 方案都逼你三选一：

- **声明式 + 虚拟 DOM**（React Native、Flutter）：一门语言，但要在每个平台上再维护一套渲染引擎，调试时只能对着桥接层的堆栈发呆。
- **生成原生源码**（Kotlin / Swift / ArkTS）：快、原生，但改一行就要重新发版，工作量按平台数量翻倍。
- **WebView 套网页**：一致，且一致地不像原生。

OmniUI 走第四条路。**逻辑层只输出"名字 + 意图"的语义树，各平台用自己的原生控件把它画出来。** 布局、动画、密度、安全区、深色模式全部留在原生侧 —— 因为那边本来就做对了。

## 一个页面长什么样

```ts
import {
  button, card, stack, text, textField,
  type OmniEvent, type Page, type PageContext, type RenderResult,
} from '@omniui/core';

export class LoginPage implements Page {
  private error = '';

  render(): RenderResult {
    return stack({
      key: 'page',
      axis: 'vertical',
      background: 'bg-page',
      padding: { top: 'space-24', leading: 'space-20', bottom: 'space-24', trailing: 'space-20' },
      spacing: 'space-16',
      children: [
        text({ key: 'brand', text: 'Aurora Store', textStyle: 'title' }),
        card({
          key: 'form',
          axis: 'vertical',
          spacing: 'space-12',
          shadow: 'shadow-card',
          children: [
            textField({ key: 'phone', value: '', placeholder: '手机号', changeAction: 'phone' }),
            button({ key: 'submit', label: '登录', role: 'primary', action: 'submit' }),
            ...(this.error ? [text({ key: 'error', text: this.error, color: 'destructive' })] : []),
          ],
        }),
      ],
    });
  }

  dispatch(event: OmniEvent, ctx: PageContext): void {
    if (event.kind === 'action' && event.id === 'submit') ctx.push('hall');
  }
}
```

注意**没有**什么：没有 `x`、没有 `y`、没有 `width: 320`、没有样式表、没有 `useState`、没有依赖数组。`space-20`、`bg-page` 是交给平台解析的名字；`role: 'primary'` 才是让按钮"长得像按钮"的东西。

## 怎么运作

```
        你的 TypeScript                        平台侧
┌─────────────────────────────┐        ┌──────────────────────────────┐
│  页面 · 状态 · dispatch     │        │  Android   (View)            │
│  render() -> 元素树         │        │  iOS       (UIKit)           │
└──────────────┬──────────────┘        │  鸿蒙      (ArkUI)           │
               │  Frame                │  Web       (DOM)             │
┌──────────────▼──────────────┐        └──────────────▲───────────────┘
│  @omniui/core               │                       │
│  元素模型 · 令牌 · 页面栈   │      Commit           │
└─────────────────────────────┘───────────────────────┘
```

原生侧要实现的接口只有**一个方法**：

```ts
interface AppHost {
  commit(update: Commit): void;
}
```

五个字段，一个方法。这就是"接一个新平台"的全部工作量 —— 所以加鸿蒙是一周末的事，不是一个季度。细节见 [实现渲染器](./docs/writing-a-renderer.md)。

## 设计铁律

不可协商，也是"看起来像原生"的根本原因：

1. **逻辑层永不出现像素。** 只描述结构和意图。
2. **用令牌，不用数值。** `space-16`、`bg-surface`、`radius-card`、`size-control`。
3. **六个布局字段是四个平台布局系统的交集。** 不写第四个布局引擎。
4. **一次交互一帧。** `render()` 返回整棵树，宿主按 `key` 做 diff。没有细粒度更新协议，没有依赖追踪。
5. **`role` 决定外观。** `primary` / `destructive` / `plain` —— 按钮是原生按钮，不是套了样式的 `div`。
6. **列表自己上报可见区间。** 五万行的列表只挂 7 行。
7. **不提供 CSS，也不留 CSS 后门。** `native` 按名字嵌入宿主视图，但不允许偷偷塞样式。

## 快速开始

还没发 npm —— 目前是一个 clone 下来用的工作区。

```bash
git clone <this-repo> omniui
cd omniui
npm install

npm run build     # 类型检查 + 打包示例 + 重新生成文档
npm run serve     # http://127.0.0.1:4391/examples/mall/index.html
```

只要 Node 20+，别的都不用。打包器只依赖 `typescript` —— 依赖树里没有原生二进制，所以 Windows 和 CI 上 `npm i` 都不会炸。

### 自己的应用

```
my-app/
├── omniui.config.json
├── index.html
└── src/
    ├── app.ts       # createWebApp({ container, pages, initial })
    ├── theme.ts     # defineTokens({ ... }) —— 你的品牌，不是框架的
    └── pages/
        └── home.ts
```

```json
{ "entry": "src/app.ts", "theme": "src/theme.ts", "global": "MyApp" }
```

```bash
npm run build:check
node build/packages/codegen/src/cli.js my-app
```

会产出三个文件：`app.js`（打包结果）、`tokens.json`、`schema.json`（原生渲染器读它）。

## 现状

如实写，因为框架的缺口和它的功能一样重要。

| | |
| --- | --- |
| **已可用** | Web 渲染器（DOM）、元素模型、令牌、页面栈、虚拟列表、校验、打包器、codegen CLI、70 个单测、13 步浏览器 e2e |
| **结构完整，尚未出图** | Android 渲染器：16 种 kind → Kotlin View、QuickJS 宿主、JNI 边界已端到端验证 —— 但还没在真机/模拟器上跑过一帧 |
| **还没有** | iOS / 鸿蒙渲染器、动画 API、代码分割、npm 发布 |
| **明确不做** | CSS、声明式 UI、JS 布局引擎、分平台界面代码 |

Android 这一栏我不想打个勾就算了。**已验证**：52 个 Kotlin 类零警告编译、
C 桥接编译链接并恰好导出 5 个 JNI 符号、bundle 在完全没有 DOM 的环境下能跑、
20 项检查通过真实 `.so` 驱动 login → hall → create。**未验证**：一个像素都还没在
真机上画出来。两张清单和一条上游 bug 都写在 `docs/android-renderer.md` 里。

示例商城是真的：登录表单、带分类筛选的虚拟列表大厅、带 spinner 和积分扣减的生成流程。它走的就是将来原生渲染器要走的那条代码路径。

## 仓库结构

```
packages/
  core/       元素模型、令牌、运行时、页面栈、校验、schema
  web/        DOM 渲染器 —— 参考实现
  android/    QuickJS 宿主 + Kotlin View 渲染器
  codegen/    零依赖打包器 + `omniui` CLI
examples/
  mall/       完整示例，零像素字面量
tests/
  unit/       App、TokenResolver、VirtualList、validateTree、打包器
  e2e/        通过 DevTools 协议驱动真实 Chrome
docs/         架构、元素参考、令牌、渲染器规范
scripts/      文档生成器、图标生成器、静态服务器、无头验证脚本
```

## 文档

- [架构](./docs/architecture.md) —— 三层结构与理由
- [元素参考](./docs/element-reference.md) —— 16 种元素，由 schema 生成
- [设计令牌](./docs/tokens.md) —— 用命名代替数值
- [实现渲染器](./docs/writing-a-renderer.md) —— 接一个新平台
- [Android 渲染器](./docs/android-renderer.md) —— 验证了什么、没验证什么、为什么

## 让几端保持一致

这套东西要解决的问题，直说：**改一处 UI，不该每个平台各改一遍，更不该改完还悄悄不一致。**

四层，全是**能跑起来的检查**，不是口头约定：

| 层 | 作用 | 命令 |
| --- | --- | --- |
| **裸数字直接报错** | 写 `height: 44` 构建失败，并告诉你该用哪个 token | `npm run check:frames` |
| **语义组件** | `pageHeader`、`listRow`、`field`、`pill`、`chipGroup` —— 一份实现，所有页面共用 | — |
| **跨端快照比对** | 两端各自解析每个节点，任何分歧都打印节点路径和两边的值 | `npm run check:consistency` |
| **书面守则** | [改页面怎么改](./docs/modifying-a-page.md) —— 修改顺序 | — |

```bash
npm run check          # 四层按依赖顺序一次跑完
```

快照比对是其中最有意思的一层。它**不比像素** —— flexbox 和 `LinearLayout`
差个亚像素是合理的。它比的是两端**各自理解成了什么**：节点类型、解析后的令牌值、
布局字段、key。这是唯一能在两个布局引擎之间站得住脚的"等价"定义。

它在开发过程中抓到三处真分歧：Android 侧报颜色时丢了 alpha、icon 尺寸没解析、
两端对默认前景色不一致。这三处在 Web 侧完全看不出来。

## 自己验一遍

```bash
npm test              # 104 个单测，含 9 个"防跑偏"回归用例
npm run check         # 页面校验、跨端快照、无 DOM 运行、Android 契约
npm run test:e2e      # 真实浏览器，CDP 驱动
```

每个都打印数字，而不只是"通过"。e2e 探针会报建了几行、滚动偏移落在哪、
树里有多少节点 —— 所以回归会表现为**数字变了**，而不是**颜色变了**。

## 参与

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。一句话：`npm test` 必须过；文档是生成的（`npm run docs`）不要手改；新增元素类型要同时有 schema 条目和各平台渲染实现。

## 许可证

MIT，见 [LICENSE](./LICENSE)。
