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
| element | 建筑 | 共同表达一个含义的一组源码 |

仓库自带一块虚构的示例大陆 **店面**，用来看 3D。给真实仓库建的本体、航线和已发布世界只留在本机，不进版本库。本机如果已经有 `world/catalog.json`，查看器改用那里的项目和版本。

这四层的判定以 Ontology Atlas 的规范为准，见 `ontology-atlas/docs/ONTOLOGY-ATLAS-SPEC.md` 第 2 节。区是一项改写实现后仍然成立的长期职责，不是目录。镇是一项能观察到的能力，不是类名。建筑是实现这项能力的一个角色；能打开的源码是证据。规范明确排除「一个文件一座楼」，也排除用路径当标题。

本地打开 Atlas 的网页：在 `ontology-atlas/` 执行 `pnpm dev`，浏览器访问 <http://127.0.0.1:3000/>。这是源码里的开发服务器。安装版桌面应用不走这个端口。

## 快速开始

克隆本仓库后，用 Cursor 或其他 AI 工具打开它，输入这一句：

```text
按项目README.MD启动并自动配置
```

这是启动方式。代理读下一节，装好依赖、接上本体引擎，并打开查看器。

然后打开 <http://127.0.0.1:4173/>。

1. 在顶栏选项目和版本。没有本机目录时，看到的是示例大陆「店面」。
2. 在左上角选一条动作，点 **起飞**。
3. 空格暂停或继续。右侧圆钮分别是切换视角、暂停、重置。右侧竖着的是比例尺。滚轮或双击可以放大到一栋建筑。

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

整仓源码都要建，不要抽样，也不要发明仓库里不存在的文件。先只读勘察，再写入概念：大陆、区、镇、建筑。一座建筑是一个实现角色，把共同表达这一个含义的源码收成一组，不要按文件各建一座，也不要用文件名或路径当标题。`path` 写这组源码的主入口，正文里用列表写出同组的其余相对路径。标题和摘要用人话，摘要要让人看得出这组文件一起做什么。校验没有 error 之后，定义一条人能读懂的航线，站点必须是已经写过的建筑。然后发布。已有大陆的旧版本保留。

只改本仓库的 atlas、航线和 world。这些目录不进版本库。不要改被建模的那个仓库，也不要提交或推送。

做完告诉我：大陆名、区、镇、建筑的数量、航线在说什么，以及在查看器里选哪一版、哪一条动作起飞。
```

发布之后刷新 <http://127.0.0.1:4173/>，选中这块大陆的最新版本，选中动作，起飞。

## 漫游导览

用户在 AI 工具里只输入这一句即可，不要先追问：

```text
调用MCP，帮我给Foundation构建漫游导览脚本，学习整个架构
```

收到这句话时，用本仓库的 CodeLand MCP，按下面做完：

1. 调用 `outline_architecture`，`project` 写 `Foundation`。它就是大陆「基础平台」。大纲只读，不要改概念，也不要重新建模或发布。大纲把系统的前端区排在第一个，其余区保持原来的先后。
2. 用大纲里的标题和摘要写一份导览，调用 `define_tour`。每一步写两段话，都用 markdown，不要用文件路径当介绍。`say` 是专业讲解。`casual` 是轻松讲解，可以用 emoji，把同一件事说得更容易听懂。步骤顺序固定：先一步俯视整座大陆；然后按大纲的区序，每个区一步俯视，紧接着这个区里的每个镇一步俯视，再靠近该镇的第一座建筑；最后一步跳出，回到整座大陆。这样第一座被讲解的区就是系统的前端。
3. `id` 用 `learn-the-architecture`。已有同名脚本就覆盖。某一步被拒绝时，按它指出的 slug 改完再提交。
4. 做完只告诉用户：导览标题、步数，以及刷新 <http://127.0.0.1:4173/> 后选「基础平台」的最新版本、选这份导览、点「导览」。

导览是一份由调用方写好的脚本。查看器按步骤移动镜头，并用打字机打出当前风格的文字。它不另编介绍。

`focus.ref` 用 Atlas 的 slug 或 uid。`focus.kind` 是 `project`、`domain`、`capability`、`element`。`gaze` 是 `near`（靠近）、`down`（俯视）、`side`（侧视）、`out`（跳出一层）。`say` 和 `casual` 都可以是 markdown：标题、列表、加粗、斜体、行内代码和链接。未知概念会被拒绝，并指出那一步。脚本写在 `codeland/tours/`，不进版本库。`list_tours` 列出已经保存的脚本。

也可以把同一份 JSON 用左上角的「载入脚本」直接播放。`project` 省略时，步骤必须都属于当前这块大陆。

```json
{
  "title": "先看整座大陆，再从界面走进去",
  "project": "base-platform",
  "steps": [
    {
      "say": "这是整座大陆。每个区是一项长期职责。",
      "casual": "🙂 先看整座大陆。**区**是一件长期要做的事。",
      "focus": { "kind": "project", "ref": "base-platform" },
      "gaze": "down"
    },
    {
      "say": "插件化前端这一区，是人打开系统时先看见的界面。",
      "casual": "🖥️ 从前端开始。打开系统，第一眼就是这一区。",
      "focus": { "kind": "domain", "ref": "domains/fd-shell" },
      "gaze": "down"
    },
    {
      "say": "这座建筑是宿主的实现。",
      "casual": "走进这一座，看看页面是怎么被装起来的。",
      "focus": { "kind": "element", "ref": "elements/fd-host-core" },
      "gaze": "near"
    }
  ]
}
```

播放时，浮动屏打出当前这一步。屏顶可以换成轻松或专业。大纲列出每一步，点一行就切过去。屏可以拖动，右下角可以改大小。空格、暂停和继续停住镜头和打字。下一步跳过当前步，上一步回到上一步并从头打。近景、俯视、侧视、跳出只改这一步的镜头，下一步仍按脚本的 `gaze`。

## 飞行路线

用户要一条能起飞的路线时，把这一句发给 AI 即可：

```text
调用MCP，帮我给Foundation定义一条飞行路线，从打开系统开始，顺着一次真实使用把建筑飞一遍
```

收到这句话时：

1. 调用 `outline_architecture`，`project` 写 `Foundation`。不要改概念，也不要重新建模。
2. 调用 `define_roam`。`action` 写成人能听懂的一次使用。`capability` 用这次使用所在的镇。`stops` 按使用顺序写建筑的 slug，第一站从系统的前端里选。站点必须是大纲里已有的建筑。
3. 被拒绝时，按它指出的 slug 改完再提交。不要发布新版本，除非这条路线需要出现在已经发布的世界上：需要时再调用 `publish_world`。
4. 做完只告诉用户：这条动作在说什么、飞过哪些建筑，以及刷新查看器后选哪一条动作、点起飞。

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
| `codeland/tours/` | 本机导览脚本，不进版本库 |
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
