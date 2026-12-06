# CodeLandNo0123D

<p align="center">
  <strong>零一的代码，转换成 3D 世界大陆。</strong><br />
  From zeros and ones to a 3D continent you can fly across.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-285b4a.svg" /></a>
  <a href="#快速开始"><img alt="local viewer" src="https://img.shields.io/badge/viewer-127.0.0.1%3A4173-e88c48.svg" /></a>
</p>

<p align="center">
  一个给程序员看的 3D 大陆。代码按本体落成区、镇和建筑。<br />
  一次用户操作，是骑着扫帚沿声明顺序飞过的一条航线。
</p>

## 名字从哪来

**CodeLandNo0123D** 是「零一的代码转换成 3D 世界大陆」。

`01` 是代码的零和一，`3D` 是它被看成的那块大陆。中间的 Land，是这整块地图：能降落、能飞、能换项目和版本，而不是一张只供浏览的架构图。

## 初衷

AI 编程到来之后，几乎每个写代码的人都碰上同一件事：自己对结构的理解，跟不上 AI 改代码的速度。这就是 **AI 代码架构焦虑**。

把代码讲清楚的工具已经很多。Ontology Atlas、代码图、静态分析，都能给出结构。它们的视图最多带一点基础的三维图谱。程序员还是很难一眼看见架构的样子，也缺少理由反复打开它。问题常常不在「能不能分析」，而在用的时候没有乐趣。

CodeLand 只做这件事的体验：

- 这是一座 3D 大陆。区、镇、建筑对应本体里的领域、能力和代码元素。建筑的高矮胖瘦来自代码体量。造型有趣就够了，不追求写实。
- 核心交互是 **漫游**。一个小人骑着扫帚，像飞过一座城，按一次用户操作声明的顺序，从一栋建筑飞到下一栋。入口是用户动作，不是目录树。
- 它不做更深入的操作。不能从一栋建筑上提 PR，也不把地图变成又一个 IDE。
- 产品免费。看世界、建本体、本地发布，都在自己的机器上完成。

和 ExplorViz 那类严谨的架构工具相比，这里故意偏游戏、偏艺术。城市这个比喻很老了。CodeLand 把力气放在「愿意再看一次飞行」。

## 大陆上有什么

| 本体 | 在大陆上 | 意思 |
| --- | --- | --- |
| project | 大陆 | 一个代码工程 |
| domain | 区 | 一块长期职责 |
| capability | 镇 | 人能说清的一项能力 |
| element | 建筑 | 一个真实的源码文件 |

仓库自带一块虚构的示例大陆 **店面**，用来看 3D。给真实仓库建的本体、航线和已发布世界只留在本机，不进版本库。本机如果已经有 `world/catalog.json`，查看器改用那里的项目和版本。

## 快速开始

克隆本仓库后，用 Cursor 或其他 AI 工具打开它，输入这一句：

```text
按项目README.MD启动并自动配置
```

这是启动方式。代理读下一节，装好依赖、接上本体引擎，并打开查看器。

然后打开 <http://127.0.0.1:4173/>。

1. 在顶栏选项目和版本。没有本机目录时，看到的是示例大陆「店面」。
2. 在左上角选一条动作，点 **起飞**。
3. 空格暂停或继续。右侧圆钮分别是切换视角、暂停、重置。底部是比例尺。双击空白处朝那里放大。

自己做同一件事时，在仓库根目录执行 `npm run setup`。

## 按项目README.MD启动并自动配置

收到「按项目README.MD启动并自动配置」时，在本仓库根目录执行，不要先问用户：

1. 运行 `npm run setup`。
2. 读它打印的每一行。
3. 退出码 `0`：查看器在 <http://127.0.0.1:4173/>，Ontology Atlas 的 MCP 程序可用。
4. 退出码 `2`：查看器已经打开，MCP 还缺 Node.js 24、pnpm 或 Rust。装上缺的那一项，再运行一次 `npm run setup`。只看已经发布的大陆时，查看器打开即可。
5. 退出码 `1`：查看器没起来。按打印出来的日志修，然后重跑。
6. 在 Cursor 里启用 MCP 服务器 `codeland`。配置写在 `.cursor/mcp.json`，命令是 `node codeland/mcp.mjs`，工作目录是本仓库根目录。其他 AI 工具用同一条命令。
7. 可以写入 `atlas/`、航线和 `world/`。这三处已被 git 忽略，不要强制加进版本库。
8. 做完只报告三件事：查看器地址、MCP 能否用、还缺什么。

`npm run setup` 会安装查看器依赖，写好 `codeland` 的 MCP 配置，并在缺少时把 [Ontology Atlas](https://github.com/wlsdks/ontology-atlas) 克隆到 `ontology-atlas/`（这个目录不进版本库）。本机还没有可用的 MCP 程序时，它在那里执行 `pnpm install` 和 `pnpm mcp:build-binary`。程序已经编译过就不再编译。最后，若 <http://127.0.0.1:4173/> 还没有查看器，它在后台启动。

只看 3D 时，当前的 Node.js LTS 即可。编译 Atlas 需要 Node.js 24 和 Rust。

## 给另一个仓库建模

本体规则不在这个仓库里实现。上一节的 `npm run setup` 会把引擎放进 `ontology-atlas/`。

在 Cursor 里启用 CodeLand MCP 后，把下面这段发给代理。把三处尖括号换成你的仓库。

```text
用本仓库已配置的 CodeLand MCP，对下面这个本地仓库做本体建模，并发布成一块大陆。

仓库绝对路径：<绝对路径>
大陆名称：<名称>
这是什么：<一两句人话>

整仓源码都要建，不要抽样，也不要发明仓库里不存在的文件。先只读勘察，再写入概念：大陆、区、镇、建筑。每座建筑对应一个真实源码文件，路径用该仓库内的相对路径，标题和摘要用人话。校验没有 error 之后，定义一条人能读懂的航线，站点必须是已经写过的建筑。然后发布。已有大陆的旧版本保留。

只改本仓库的 atlas、航线和 world。这些目录不进版本库。不要改被建模的那个仓库，也不要提交或推送。

做完告诉我：大陆名、区、镇、建筑的数量、航线在说什么，以及在查看器里选哪一版、哪一条动作起飞。
```

发布之后刷新 <http://127.0.0.1:4173/>，选中这块大陆的最新版本，选中动作，起飞。

```mermaid
flowchart LR
  agent[编程代理]
  mcp[CodeLand MCP]
  atlas[Ontology Atlas]
  vault["atlas/ 本体"]
  world["world/ 已发布世界"]
  viewer[3D 查看器]
  agent --> mcp --> atlas --> vault --> world --> viewer
```

## 开发时这几项目录

| 路径 | 内容 |
| --- | --- |
| `src/` | Vite + Three.js 查看器 |
| `codeland/` | 勘察、写入、校验、漫游、发布，以及 MCP |
| `atlas/` | 本机本体。一个概念一个 Markdown，不进版本库 |
| `codeland/roams/` | 本机航线，只引用 vault 里已有的 slug，不进版本库 |
| `world/fixture.json` | 仓库里唯一的示例世界「店面」 |
| `world/catalog.json`、`world/projects/` | 本机已发布的项目和版本，不进版本库 |

查看器先读本机目录。没有目录时用 `world/fixture.json`。

## 作者

Simon

- 邮箱：simon.wzb@qq.com
- 微信：wherethebug
- 仓库：<https://github.com/SimonV89/CodeLandNo0123D>

## 许可证

本仓库使用 [MIT](LICENSE)，版权归 SimonV89。

Ontology Atlas 是独立项目，许可证仍是它自己的 MIT，不因出现在这份说明里而改变。
