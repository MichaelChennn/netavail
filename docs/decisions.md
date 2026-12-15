# 决策记录

记录已经确认、后续实现要遵守的决定。每条写明内容和原因。要推翻某一条时，不删除原条目：把它标成"已作废"，再新增一条说明原因。

状态：**已定** = 已确认；**待定** = 有倾向但还没最终确认。

---

## D1 用 Rust 重写 PyRBD-Suite（已定，2026-11-16）

用 Rust 重写 PyRBD-Suite 的 C++ 核心和 Python 胶水层，新仓库为 netavail。PyRBD-Suite 暂时冻结。

原因：
- 构建简单：cargo + maturin 取代 CMake + pybind11 + conda gcc 11。
- 跨平台多线程：rayon 不依赖编译器支持。OpenMP 在 Mac 上无法构建，因为 Apple clang 不支持它。
- 同一个 Rust 核心可以直接用于 Tauri 桌面 app 或浏览器 WASM。

不作为理由的：单纯追求性能。Rust 与 C++ 性能持平，算法本身才是耗时大头。

## D2 算法整体思路不变，允许一致性所需的小改动（已定）

只做等价翻译。为了得到一致结果，可以做小改动，例如显式规定排序顺序、把不稳定排序换成稳定排序。算法改进留到重写完成之后再做。

## D3 "结果一致"的定义（已定）

- 路集、割集：每个集合内部排序，集合列表再按（长度、字典序）排序，之后完全相等。
- 可用度：和参考答案 CSV 比较时，绝对误差 ≤ 1e-9；和暴力枚举比较时，绝对误差 ≤ 1e-12。参考 CSV 只保留 9 位小数，舍入误差最大 5e-10，再加上浮点误差，正好卡在 5e-10 会误判，所以留一倍余量（2026-11-16 修改，核对结果见 `tools/check_reference.py`）。
- 中间表示不要求逐字一致，包括布尔表达式字符串和 SDP 项的顺序。

原因：现有 C++ 本身就做不到跨平台逐比特一致。一是 `sdp.cpp` 里 `std::sort` 对等价元素的顺序不确定；二是 `-march=native` 下可能生成 FMA 指令，影响浮点末位。

## D4 Cargo workspace 分层（已定）

一个仓库包含多个 crate：

- `netavail-core`：纯算法，不做 IO，也不依赖其它 crate。
- `netavail-io`：拓扑和结果的读写。
- `netavail-py`：Python 绑定。
- `netavail-cli`：命令行工具。
- 以后再加 app 层（Tauri 或 WASM）。

依赖方向只能向下。详见 [architecture.md](architecture.md)。

> 2026-11-16 更新：crate 列表由 D21 取代。`netavail-py` 推迟，新增 `netavail-wasm`。

## D5 保留 Python 入口（已定）

用 PyO3 + maturin 构建，发布 abi3 预编译 wheel（Linux、macOS、Windows），研究者 `pip install netavail` 就能用，不需要编译器。Python API 尽量沿用 `pyrbd_suite` 的函数名。networkx 作为可选依赖，只出现在 Python 侧的薄包装里，Rust 不认识 networkx 对象。

App 本身不依赖 Python。

## D6 不使用 networkx / rustworkx 的替代品（已定）

算法只需要 `Vec<Vec<NodeId>>` 邻接表。networkx 原来只负责 JSON（node_link 格式）读写和重新编号，在 `netavail-io` 里自己写。以后需要通用图算法时用 petgraph。

> 2026-11-16 更正：现有拓扑 JSON 实际不是 node_link 格式，见 D24。rustworkx 是给 Python 用的库，这里用不上。

## D7 节点状态用 `Lit(u32)` newtype，去掉 +1 偏移（已定）

编码为 `node << 1 | is_down`，占 4 字节，性能与 int 相同。节点 ID 内外统一从 0 开始，不再需要 0 号节点的 +1 偏移。

不用 `enum { Up(u32), Down(u32) }`：它占 8 字节，会让集合的内存翻倍，排序也会变慢。

## D8 `Lit` 的排序必须复刻 C++ 的有符号整数顺序（已定）

排序键为 `is_down ? -(node+1) : (node+1)`：先排不可用的节点，节点号从大到小；再排可用的节点，节点号从小到大。这和 C++ 内部用 1 起始的有符号 int 排序结果相同。SDP 的分解顺序依赖这个顺序，所以必须有单独的测试锁住。

## D9 标准答案来源（已定）

来源是 `~/Workspace/mincutset-availability-estimation/topologies/<Topo>/`，包含 Pathset、Mincutset、Availability、BoolExpr*.csv。

- 小于 1MB 的小拓扑复制到仓库的 `tests/reference/`（2026-11-16 由 `tests/golden/` 改名），每次 `cargo test` 都跑。
- 大拓扑通过环境变量 `NETAVAIL_REFERENCE_DIR` 引用，测试标记为 `#[ignore]`，不进仓库。目录总共 9.2G，其中 `Germany_50/BoolExprSDP` 就有 8G。

PyRBD-Suite 的旧 benchmark CSV 只记录耗时和集合个数，只能用于性能对比。

2026-11-16 用 `tools/check_reference.py` 核对了 8 个小拓扑，结论如下：
- pickle 和 `PyRBD-Suite/data/topologies/<T>.json` 的节点、边完全一致，编号相同。
- 路集恰好是所有**无捷径路径**（induced / chordless path：路径上任意两个不相邻的节点之间没有边）。节点也会故障，所以有捷径的路径包含了更短路径的全部节点，不是最小路集。例如完全图 dfn-bwin 中，每个节点对只有 `[s, d]` 一条。
- 每个割集都是路集的极小碰撞集（能切断所有路径，去掉任何一个节点就切不断）。是否漏了割集，留给暴力验证检查。
- 可用度按"所有节点取同一个 p、链路完美"计算，和参考值的差 ≤ 5e-10（在 1e-9 阈值内）。

## D10 第一批移植 `minimalpaths` 和 `mcs`（已定）

（2026-11-16 起改用新名：`minimalpaths` 即 `dfs`，`mcs` 即 `cut_disjoint`，见 D27。）

mcs 可用度计算直接用标准答案里的割集作为输入，这样它的测试不依赖任何割集算法。之后再移植割集算法、pathset 可用度和 SDP，SDP 放最后。

## D11 不考虑论文复现（已定）

每篇论文在 shakthij98 的仓库里都有对应实现。netavail 的目标是做一个好用、快速的后端和 app。

## D12 项目名 netavail（已定）

crates.io 和 PyPI 上都没有被占用。GitHub 上有一个无关的同名 ping 工具（riordanmr/netavail，0 星），已确认不介意。仓库地址：https://github.com/MichaelChennn/netavail

## D13 许可证 MIT，保留上游版权行（已定）

和三个上游仓库一致。LICENSE 原样保留 PyRBD++/PyRBD3 和 Fast-MCS 的版权行，再加上 netavail 本身的一行。

待办：以后请导师把 Yaxuan Chen 加进 Fast-MCS 的版权行；导师改了之后，同步更新这里的 LICENSE。

## D14 论文引用通过 CITATION.cff、README 和代码注释落实（已定）

MIT 本身不要求引用论文，引用的要求通过以下方式落实：

- `CITATION.cff` 列出三篇论文，GitHub 据此显示 "Cite this repository"。
- README 的 Citing 一节。
- 每个算法模块的文档注释写明出处论文。

算法与论文的对应关系：

| 算法 | 引用论文 | 状态 |
|---|---|---|
| `cnf_tree`（割集） | Fast-MCS | 已确认（2026-11-16） |
| `shannon`、`multiplication`（割集）、SDP 可用度 | PyRBD3 | 推断：这些算法在旧的 pyrbd3 包里 |
| `combination`、`combination_matrix`（割集）、MCS / pathset 可用度 | PyRBD++ | 推断：这些算法在旧的 pyrbd_plusplus 包里 |
| `minimalpaths`（路集） | 待确认 | |

注意：`cnf_tree` 的旧实现放在 pyrbd3 包里，但应该引用的是 Fast-MCS 论文。所以"代码在哪个包"不能直接当作"引用哪篇论文"，两条推断项在移植对应模块时还要再确认一次。

表中是旧算法名，新旧名对应关系见 D27。

PyRBD3 论文已正式发表于 IEEE FNWF 2025：https://ieeexplore.ieee.org/document/11317672

## D15 App 先做浏览器版（WASM），桌面端以后再说（已定，2026-11-16）

core 编译成 WebAssembly，在浏览器的 Web Worker 里运行。整个 app 是纯静态文件，不需要服务器。

原因：用户打开网页就能用，不用安装任何东西。core 与形态无关，以后做 Tauri 桌面版可以直接复用。

约束：core 里不能用 `std::time::Instant`（在 wasm 下会 panic），也不能用 `std::thread`。计时只在适配层做。CI 每次都编译 `wasm32-unknown-unknown` 目标，一旦误用会立刻报错。

## D16 部署到 GitHub Pages（已定）

由 GitHub Actions 依次执行 `wasm-pack build` 和 `vite build`，再把产物发布到 Pages。

原因：仓库本来就是 public，不用另开服务。Vercel 默认构建环境里没有 Rust，还得多处理一步。

## D17 浏览器并行：多个 Worker 按节点对分工（已定）

不用 wasm 的共享内存多线程。共享内存需要 COOP/COEP 响应头，而 GitHub Pages 不能设置这两个头。各节点对的计算互相独立，按节点对拆给多个 Worker 就足够了。

## D18 链路故障（`to_link_graph`）不进首批（已定）

它只是一个图变换，放在 `transform.rs`，算法本身不知道链路的存在，阶段 4 再补。标准答案假设链路完美，首批用不上它。

## D19 阶段顺序：先 wasm + 网页，后 Python 绑定（已定）

阶段 3 改为：wasm 适配层 + 最小网页 + 部署到 Pages。Python 绑定往后挪。

## D20 命名：`sets/minimalcuts/` 与 `sets/minimalpaths` 对应（已定）

各割集算法放在 `sets/minimalcuts/` 目录下，不叫 `cuts/`。路集算法相应放在 `sets/minimalpaths/` 目录下（第一个是 `dfs.rs`）。

## D21 仓库顶层布局（已定，2026-11-16，更新 D4）

- `crates/netavail-core`：算法。不做 IO、不计时、不开线程，不依赖其它 crate。
- `crates/netavail-io`：拓扑 JSON、结果文件、参考答案的解析与对拍。
- `crates/netavail-wasm`：浏览器适配层（wasm-bindgen）。
- `crates/netavail-cli`：命令行。
- `web/`：前端（不是 Rust 包，所以不放在 `crates/` 里）。
- `tests/reference/`、`tools/`、`docs/`。

`netavail-py` 和 `apps/desktop` 等到要用时再建，不提前创建空目录。

io 从 core 里拆出来，是为了让 core 只处理内存数据：这样它容易测试，而且浏览器、CLI、Python 用的是同一份算法代码。

## D22 core 的基本类型（已定）

- `NodeId = u32`，从 0 开始。
- `NodeSet = Vec<NodeId>`：一条路径或一个割集，不带符号。
- `Term = Vec<Lit>`：可用度计算中的乘积项，带符号。两者分开，带符号的数据就不可能误传给需要路集的函数。
- `SetFamily { kind: Paths | Cuts, src, dst, sets }`：一个节点对的全部路集或割集，自带 src、dst、kind。
- 集合内部保持算法原样输出的顺序（路径顺序就是路由经过的顺序，SDP 可能依赖它）。另外提供 `normalize()`，按 D3 规范化后用于比较。
- `ProbabilityMap` 是一个数组，按 `Lit` 的内部值交错存放 `p, 1-p`，查询就是 `probs[lit.0]`，不需要分支。`1-p` 在构造时算一次，和 C++ 一样，所以浮点结果相同。

## D23 Graph（已定）

`Graph` 只表示无向简单图，内部是邻接表。邻居顺序等于边在文件中出现的顺序，照搬 Python `graph_to_adjlist` 的做法，因为 DFS 的输出顺序取决于它。`Graph::from_edges` 遇到自环、重复边或节点号越界时返回错误，并指出是哪条边。

## D24 拓扑文件格式（已定）

沿用 PyRBD-Suite 前端的 JSON 格式：`{name, nodes: [{id, label, prob, x, y}], edges: [{source, target, prob}]}`。交接文档里说它是 networkx node_link 格式，这一说法有误。已核对 `PyRBD-Suite/data/topologies/` 下全部 18 个文件：id 都是按顺序排列的 `"0"`…`"n-1"`，没有重复边，也没有自环，prob 全部是 1.0。

- 字符串 id 按在 `nodes` 数组里出现的顺序映射成 0…n-1，原始 id 和 label 保留下来，用于显示。
- 加一个可选字段 `"version": 1`，以后改格式时用它区分新旧版本。
- 暂时不支持 node_link 格式。networkx 图由以后的 Python 包装层自己转换。
- 坐标、label、名字、链路概率只存在 io 的 `Topology` 里，core 不知道它们。
- 概率有两个来源：`ProbabilityMap::from_nodes`（使用文件里每个节点的 prob）和 `ProbabilityMap::uniform(n, p)`（所有节点取同一个 p，参考答案就是这样算的）。

## D25 不引入数据库（已定）

网站是纯静态的，没有服务器。保存方式分三层：

1. 导出、导入 JSON 文件。这是唯一可靠的备份方式。
2. 浏览器 IndexedDB：按浏览器保存，清除网站数据后就没了。
3. 分享链接：把压缩后的拓扑写进 URL。

只保存拓扑，不保存计算结果。结果可能很大，而且随时可以重新算出来。只有将来需要账号、跨设备同步时，才考虑托管数据库。

## D26 算法接口：三类 trait + 注册表（已定）

```
Graph ──[PathAlgorithm]──► 路集 ──[CutAlgorithm]──► 割集
                            └──►[AvailabilityAlgorithm]◄──┘
```

- `PathAlgorithm::find(graph, src, dst, ctl) -> SetFamily`
- `CutAlgorithm::from_paths(paths, ctl) -> SetFamily`：割集算法以路集为输入。依据：现有 5 个割集算法开头都先调用 `minimalpaths`。这样同时要路集和割集时，路集只算一次；测试割集算法时，也可以直接用参考答案的路集作输入。将来如果出现直接在图上求割集的算法，再新增一个 trait。
- `AvailabilityAlgorithm::prepare(sets, ctl) -> Box<dyn Prepared>`，再调用 `Prepared::evaluate(probs) -> f64`。prepare 比较慢，和概率无关；evaluate 很快，可以对多组概率重复调用。如果传入的 kind 和 `input()` 不一致，运行时报错。
- `AlgoInfo { id, name, summary, version, aliases, citation }`。`version` 用来让缓存失效（D28），`aliases` 存旧名（D27）。
- 注册表 `registry.rs` 列出全部算法。网页、CLI、一致性测试都从这里读取。加一个新算法 = 新建一个文件 + 在注册表里加一行。
- 首批不设计算法参数（`combination` 的 `order` 一直用默认值），等真的需要时再加。
- 布尔表达式和 debug 输出先不做。

## D27 算法命名（已定）

id 用在代码和命令行里；name 是界面上的短名（≤ 18 字符）；summary 是一句话说明，作为鼠标悬停提示。旧名保留为别名。

| 类别 | 旧名（别名） | id | name |
|---|---|---|---|
| 路集 | `minimalpaths` | `dfs` | DFS |
| 割集 | `cnf_tree` | `decision_tree` | Decision tree |
| 割集 | `shannon` | `shannon` | Shannon expansion |
| 割集 | `multiplication` | `path_product` | Path product |
| 割集 | `combination` | `combination` | Combination |
| 割集 | `combination_matrix` | `combination_bits` | Combination (bits) |
| 可用度 | `mcs` | `cut_disjoint` | Cut disjoint |
| 可用度 | `pathset` | `path_disjoint` | Path disjoint |
| 可用度 | `sdp` | `path_sdp` | SDP |

`path_disjoint` 和 `path_sdp` 的名字是根据已读到的代码起的，移植时读完代码，如果名字不贴切再调整。界面先只做英文，core 里只存英文。

## D28 结果复用：图指纹和分层缓存 key（已定）

图指纹 = BLAKE3(`"netavail-graph-v1"` + n + 边数 + 排序后的边列表，每条边写成 (min, max)，整数都用 u32 小端序)。

- 参与指纹的：节点数、边集合（包括节点编号）。
- 不参与的：边的先后顺序、边的方向、概率、坐标、label、名字。边的顺序只影响集合的输出顺序，不影响集合的内容。
- 不用 Rust 自带的 `DefaultHasher`，因为它不保证跨 Rust 版本稳定，而指纹要存进浏览器和导出文件。

缓存 key 分层，每层都包含上一层的 key：

```
路集 key   = (图指纹, src, dst, 路集算法 id, version)
割集 key   = (路集 key, 割集算法 id, version)
prepare key = (集合 key, 可用度算法 id, version)
evaluate 不缓存
```

导出路集、割集时一并写入图指纹，导入时进行比对。旧的参考答案 CSV 没有指纹，导入时改做合法性检查（路径的每一步都有边，割集确实能切断 src 和 dst）。

`Graph::fingerprint()` 放在 core 的 `graph.rs`。

## D29 流水线（已定）

- `Plan { paths, cuts: Option, availability: Option }`，`Plan::new` 时检查搭配是否合法。
- 默认计算所有满足 i < j 的无序节点对，顺序和参考答案一致（`combinations(nodes, 2)`）。
- 计算的最小单位是一个节点对：`run_pair`（单线程）。`run_all` 在 feature `parallel` 打开时用 rayon，关闭时串行。
- 某一对出错只影响它自己。`PairResult` 默认只包含个数和可用度，集合本身按需再取。
- 动态分配：本地靠 rayon 的 work stealing；浏览器由主线程维护队列，哪个 Worker 空闲就发下一对给它。core 不知道 Worker 的存在。
- `Control` 是一个 trait，由适配层实现，方法都有默认实现：`check()`（取消）、`on_stage()`（计时）、`max_sets()`（上限）。浏览器默认设置上限；取消计算就是直接 terminate Worker。

## D30 缓存的位置（已定）

第一版只缓存在 Worker 内存里。主线程记录"哪一对是哪个 Worker 算的"，改概率时广播给所有 Worker，每个 Worker 只重新 evaluate 自己缓存的那些对。Worker 被 terminate 后缓存随之丢失，需要时重新计算。路集、割集持久化到 IndexedDB 以后再做。`Prepared` 无法序列化，只能留在内存里。

## D31 wasm 适配层（已定）

`netavail-wasm` 导出一个 `Engine` 类：`new(topology)`、`algorithms()`、`run_pair(plan, src, dst, scenarios)`、`reevaluate(scenarios)`、`sets(src, dst, kind)`。Plan 里写算法 id 字符串，由 Rust 在注册表里查找。各阶段的耗时由 `Control` 的实现用 `performance.now()` 记录。换拓扑时，如果指纹没变就保留缓存。

用 serde + tsify 根据 Rust 结构体生成 TS 类型，只维护一份类型定义。Worker 消息协议和 `Engine` 的方法一一对应。

## D32 前端先只做 demo（已定）

core 稳定之前，前端只是一个用来验证的 demo：原生 TS + Vite，单个页面，1 个 Worker，不用框架。功能：选示例或导入 JSON、选算法、设置概率、计算、显示进度、取消、结果表。它的作用是证明三件事：wasm 能编译、结果和参考答案一致、能部署到 Pages。

正式界面等 core 稳定后重新设计，demo 代码届时丢弃。D17 的多 Worker 并行到那时再实现。

## D33 CLI（已作废，被 D41 取代）

用 clap 解析命令行参数，一共三个子命令：

- `algorithms`：列出注册表。
- `run`：计算并输出 CSV（包含每个阶段的耗时）。可以按参考答案的格式导出集合，并附带 `meta.json`（图指纹、算法版本）。
- `verify`：和参考答案对拍。

不做 `bench` 子命令。日常的耗时对比看 `run` 的输出就够了；正式的性能测试用 criterion。

浏览器里测到的时间取决于用户的硬件，只适合同一台机器上比较算法之间的相对快慢。正式的性能数据以本地 CLI 和 criterion 的结果为准。

## D34 测试分四层（已定）

1. 单元测试：`Lit` 排序、ProbabilityMap、吸收、图指纹规则。
2. 参考答案对拍：由注册表驱动，每个阶段都用参考答案作输入。对拍逻辑写在 `netavail-io::reference`，`cargo test` 和 `netavail verify` 共用。测试文件是 `crates/netavail-io/tests/reference.rs`。缺少的参考文件要明确列为跳过，不能悄悄当作通过。
3. 暴力验证：对节点数 ≤ 12 的小图，直接枚举 2ⁿ 种节点状态，算出精确的可用度和最小割集。配合 proptest 随机生成小图。这一层不依赖旧代码，能发现旧代码本身的 bug。
4. wasm 冒烟测试：`wasm-pack test --node`，结果要和本地编译版本一致。

`tests/reference/<Topo>/` 只放 `topology.json` 和 Pathset、Mincutset、Availability 三个 CSV，不放布尔表达式文件。阶段 1 搬数据前，要先核对 pickle 和 JSON 的节点编号是否一致，以及参考可用度是否按"所有节点同一个 p、链路完美"算出。

## D35 CI 和工具链（已定）

- `ci.yml`：在 Linux、macOS、Windows 上跑 `fmt --check`、`clippy -D warnings`、`test`。Linux 上还要跑 `--features parallel`、wasm32 目标检查、wasm 冒烟测试。wasm 冒烟测试要等阶段 3 有了 `netavail-wasm` 才加（2026-11-16 补充）。
- `pages.yml`：push 到 main 后构建 demo，部署到 Pages。
- 用 `rust-toolchain.toml` 固定 Rust 版本。
- 大拓扑的参考答案只在本地，`--ignored` 测试只能在本地手动跑。

## D36 阶段 2 实现中定下的细节（已定，2026-11-17）

依赖和接口：
- core 依赖 `blake3`（feature `pure`）和 `thiserror`；`serde`、`serde_json` 只在 io 里；`proptest` 只作 dev-dependency。这条修正 D21 的"core 不依赖其它 crate"。
- `Topology::from_json` 接收 `&str`，不读文件；只有 `id`、`source`、`target` 是必填，其它字段有默认值。写出 JSON 等到阶段 3。
- `CutAlgorithm::from_paths` 保留 D26 的名字，用 `#[allow(clippy::wrong_self_convention)]` 压掉 clippy 警告。
- `dfs` 的 summary 改为 "Enumerate chordless paths by depth-first search"（D9）。
- `AlgoInfo.citation` 是 `Option<Citation>`，因为不是每个算法都有论文。
- 新增 `Lit::negate`，以及错误 `WrongInputKind`、`MissingCutAlgorithm`、`ScenarioSize`。
- `Plan` 的字段是私有的，只能通过 `Plan::new` 创建，这样搭配检查绕不过去。
- `run_pair` 只在选了可用度算法时检查场景长度，长度不对就报 `ScenarioSize`，不让 `evaluate` 越界 panic。
- 阶段出错时，`Finished` 事件照样发出；已完成阶段的集合数保留在结果里。
- `run_all` 在取消后不再开始新的节点对，返回的结果可能少于节点对数。它暂时串行，`parallel` feature 留空，到阶段 5 再接 rayon。

测试：
- 参考 Pathset CSV 的顺序和 `dfs` 的输出顺序不同，即使按长度稳定排序后也不同，所以只比较规范化后的结果。另外做过一次性核对，不在仓库里：在 8 个小拓扑的全部 1092 对上，Rust `dfs` 的输出和现在 PyRBD-Suite 的 `minimalpaths.cpp` 逐字节一致。
- 小拓扑缺参考文件时测试直接失败。D34 说的"列为跳过"只用于大拓扑。
- 暴力验证只生成连通图，每个用例取一个节点对，默认 256 个用例。
- proptest 的回归文件只在发现真实 bug 时提交；变异检查产生的回归文件删掉。
- 流水线端到端测试用"参考割集"替身代替割集算法，到阶段 4 换成注册表里的割集算法。

推迟到后面阶段：
- 缓存 key（§3.6）推迟到阶段 3，和 wasm `Engine` 一起实现。
- 边的 `prob` 范围检查推迟到阶段 4（链路故障）；现在只检查节点概率。
- `cut_disjoint` 的 `max_sets` 不限制不相交项的个数；项数上限到阶段 3（浏览器）再加。
- 推迟到阶段 4，有了第一个割集算法时再做：
  - 参考答案测试和暴力验证遍历 `registry::cut_algorithms()`。
  - 把节点对合法性检查从 `dfs` 移到公共位置。
- 下面几项等对应功能出现时再做：
  - 吸收的单元测试，等移植 `absorb_list` 时写（D34 第 1 层）。
  - 大拓扑的 `#[ignore]` 测试（读 `NETAVAIL_REFERENCE_DIR`）。
  - 导入参考 CSV 时的合法性检查（D28）。
  - `diff_sets` 同时比较 src、dst 和 kind，这项随 `netavail verify` 一起做。

## D37 阶段 3 实现中定下的细节（已定，2026-11-18）

core：
- 新增 `Control::max_terms()`，限制 `cut_disjoint` 的项数（已选项加待处理项），超出时报 `TooManyTerms`。没有复用 `max_sets`，因为项数通常比集合数多几个数量级。
- `Cache` 放在 core 里，本身只是几个 HashMap，不做 IO，由适配层持有。它记住所属图的指纹。这条细化 §3.6 "缓存存在哪里由适配层决定"。
- `run_pair_cached`：缓存命中的阶段直接跳过，也不发 stage 事件；evaluate 每次都跑；出错的阶段不写入缓存。`run_pair` 内部用一个临时缓存。

io 和 CLI：
- `StageTimer` 放在 io，包装别的 `Control`，时钟由适配层传入，单位 ms：CLI 用 `Instant`，浏览器用 `performance.now()`。缓存命中的阶段，耗时列为空。
- 结果 CSV 的列：`source,target,paths,cuts,<p> Availability…,paths_ms,cuts_ms,prepare_ms,evaluate_ms,error`。导出集合时用参考答案的格式，另附 `meta.json`。
- D36 推迟的两项已完成：`diff_sets` 同时比较 kind、src 和 dst；`validate_sets` 检查导入集合的合法性。
- CLI 暂不提供 `--threads`，到阶段 5 再加。按 Ctrl-C 后，已完成节点对的结果照样写出。`verify` 遇到缺失的文件打印 skip，有不一致时退出码为 1。

wasm 和前端：
- `Engine` 的实际接口：`new(topology)`、`load(topology)`、`topology()`、`algorithms()`、`runPair(plan, src, dst, probs)`、`reevaluate(plan, probs)`、`sets(plan, src, dst, kind)`。
  - `load` 时如果图指纹没变，就保留缓存。
  - 场景用 `probs: number[]` 表示，每个 p 是一个场景，所有节点取同一个 p。这和 CLI 的 `--p`、参考答案的约定一致。拓扑文件里每个节点自己的 prob 暂时不用。
  - `reevaluate` 只处理之前跑过、而且 plan 最后一个集合阶段已在缓存里的节点对，所以实际只会运行 evaluate。
- 浏览器的默认上限：100 000 个集合，2 000 000 个项。取消就是 terminate Worker，缓存也随之丢失。缓存本身不设容量上限，demo 可以接受；正式界面（阶段 5）再加淘汰。
- 引擎逻辑写在 `session.rs`，可以在本机测试；`lib.rs` 只负责 JS 值和 Rust 类型的转换。tsify 用 `Ts<T>`，不用 `into_wasm_abi`：后者在输入不合法时会泄漏内存，0.5.8 已将其弃用。
- 前端用 Vite 7 + TypeScript 5.9。Worker 消息是 `{id, method, args}` 形式的 RPC，每个 method 对应一个 `Engine` 方法；`open` 第一次调用时 new 一个 Engine，之后改用 load。
- 内置 16 个拓扑，跳过两个空文件。`index.json` 标出哪 8 个有参考答案。
- npm audit 报出的 picomatch ReDoS 只存在于构建工具里，不会进入页面产物，暂不处理。
- 浏览器时钟的精度大约是 0.1 ms，单对的耗时只能粗略参考。

性能（`tools/cpp_baseline/README.md`）：
- 在 8 个小拓扑上，Rust 的 `dfs` 比 C++ 快 8 到 30 倍，`cut_disjoint` 快 1.7 到 3 倍；两边的校验和一致。
- 中等拓扑（Norway 等）上，`cut_disjoint` 这个算法本身就很慢：Norway 的 0-8 一对，C++ 要 29 s，Rust 要 9 s。因此这些拓扑不进常规的 `verify` 和 benchmark。

推迟：
- 注册表里还没有割集算法，所以 demo 和 `run` 暂时算不出可用度。阶段 4 第一个移植 `decision_tree`，可用度列到时会自动出现。
- `Topology` 写出 JSON：demo 用不到，继续推迟。
- Norway、USA_26、Nobel_EU、janos-us-ca 的节点编号核对，和大拓扑的 `#[ignore]` 测试一起在阶段 4 做。
- `verify` 目前没有项数上限，大拓扑上可能跑很久。阶段 4 视需要加 `--max-terms`。

---

## D38 阶段 4 实现中定下的细节（已定，2026-11-18）

割集算法（decision_tree、shannon、path_product、combination、combination_bits）：
- 不连通的节点对得到空割集，可用度为 0。C++ 返回 {src}、{dst}。所有割集算法共用同一个节点对检查。
- decision_tree 在一次递归里求值整棵树，子树用完立即释放。clause 相乘（`common::multiply_pathsets`）由 decision_tree 和 shannon 共用。
- combination / combination_bits 去掉了 C++ 默认的 `ceil(n/2)` 阶数上限。反例是星形图：0 和 5 经 1..4 相连，唯一的内部割是 {1,2,3,4}，阶数超过上限。用户已确认 `ceil(n/2)` 不是理论上界，不再讨论。
  - 候选节点只取至少在一条路上出现的节点。
  - "自有路"剪枝：割里每个节点都需要有一条只经过它自己的路。当前阶数的组合都长不成最小割时，搜索提前停止。
  - combination_bits 跳过 1 阶割的超集。C++ 里的 DEBUG 输出已去掉。超集表可能很大，所以生成时也检查取消，表的大小计入 `max_sets`。
  - 效果（全部节点对）：Austria_24 上 C++ 约枚举 8.5 亿个组合、用时 224 s，Rust 约 19 万个、16.9 ms；Sweden 上是 20 亿对 195 万。
  - 中等拓扑上仍按组合数指数增长：Norway 取 10 对，combination 37 s，combination_bits 19 s；janos-us-ca 几分钟也跑不完。其余三种割集算法都在几秒内完成。

可用度算法：
- path_disjoint：路上的节点（包括 src 和 dst）都作为 up 项，不相交的项直接求和。不相交化的循环和 cut_disjoint 共用（`availability/disjoint.rs`）。
- path_sdp：排序改用稳定排序，key 相同的路保持字典序（C++ 的 `std::sort` 不保证顺序）。目前只有串行版。
- path_sdp 遇到重复的路或不是最小的路时，对应的乘积按 0 处理：前面某条路被当前路包含，或者某个补因子被消空，就不计这项。C++ 在这两种情况下会把补因子丢掉，结果偏大。路径算法给出的都是最小路集，所以只有导入的集合会遇到这种情况。

链路故障（D18 的落地）：
- core 的 `to_link_graph` 把第 i 条边变成节点 n+i，概率向量依次是 n 个节点值和每条边一个值。所有算法不需要知道链路。proptest 用节点和边的精确枚举对拍。
- io：边的 `prob` 必须在 [0,1] 之间；新增 `Topology::link_graph()`。`link_probabilities()` 没有加：CLI 和网页都只用一个统一的链路可用度，暂时不需要逐边的值。
- CLI：`run --link-prob <q>` 给所有链路同一个可用度；不给就当链路不会故障，也不做变换。节点对只遍历原始节点，链路节点不会作为 src 或 dst 出现。暂时不能和 `--sets-dir` 同时用：导出的集合里有链路节点，`verify` 只认原图。
- wasm：`Session` 分别为原图和链路图各保留一份缓存（两个 `Layer`），切换链路开关不会清掉对方的缓存。`runPair` 和 `reevaluate` 多一个可选的 `link_prob`；`sets` 多一个 `links` 标志。
- 网页：新增"链路可用度"输入框，留空表示链路不会故障；割集里的链路节点显示为 `u–v`。开启链路并选了割集算法时，页面提示改用 path_sdp 并把 Cuts 设为 none，但不禁用这些算法。
- 链路图会让割集方法明显变慢。Germany_17 加上链路后有 43 个节点，0→1 的路从 3 条变成 67 条。全部节点对：path_sdp 0.47 s；path_disjoint 超过 100 s；decision_tree 17.6 s，combination_bits 超过 30 s。中等拓扑上 combination 系列更慢。

测试：
- `crates/netavail-io/tests/medium.rs`：4 个 `#[ignore]` 测试，读取 `NETAVAIL_REFERENCE_DIR`，覆盖 Norway、USA_26、Nobel_EU、janos-us-ca。拓扑用 `web/public/topologies/` 里的 JSON，节点编号已核对，和参考 CSV 一致。
  - 集合合法性、路径算法、path_sdp 可用度：全部节点对。
  - 割集算法：每个拓扑均匀取 10 对；combination 系列跳过 Norway 和 janos-us-ca。
  - cut_disjoint 太慢，不进这组测试。整组 release 下约 11 s。

推迟：
- `verify --max-terms`：中等拓扑已由上面的测试覆盖，暂时用不到。
- AbsorbList 在 criterion 下的优化；path_sdp 的并行版（对应 C++ `toSDPSetParallel`，路数 ≥ 200 时才划算）。
- 割集方法在链路图上的性能。
- code review 提出、暂不处理的几项：
  - wasm 的链路图 `Layer` 改为第一次用到时才建。
  - path_sdp 排序里用二分代替 `contains`；`prepare` 不再整份克隆路集。
  - 边的 `prob` 现在会被检查，但还没有用到。不合法的值也会让拓扑加载失败，和节点的检查保持一致。


## D39 阶段 5（5a、5b）实现中定下的细节（已定，2026-11-19）

原则：
- 各算法保持用户 C++ 原版的做法，慢的算法也不再优化。它们是用户逐步改进算法的过程，留着给用户比较；想要快，直接选最快的算法。只做不改变算法相对快慢的工程改动。

core 和 CLI 并行（5a）：
- `parallel` feature 下 `run_all` 用 rayon 的 `par_iter` 并行计算节点对（`map_pairs`）。结果按节点对原来的顺序返回。取消后不再开始新的节点对，没开始的节点对不出现在结果里；并行时缺的不一定在末尾。不开 feature 时仍然串行，wasm 用的就是串行版。
- CLI 打开 core 的 `parallel`。`run --threads N`，默认 0，表示每个 CPU 核一个线程。线程池在 `main` 里建好。每个节点对用自己的临时缓存，需要导出集合时从里面取。
- Cargo 会把同一个 workspace 里的 feature 合并，所以 `cargo test --workspace` 测的是并行版。CI 另加一个 `cargo test -p netavail-core` 的 job，单独测串行版。
- 加速比（release，本机 8 核，全部节点对总时间，单位 ms，3 次取最快）：

| 拓扑 | 方案 | 1 线程 | 2 | 4 | 8 线程 | 加速比 |
|---|---|---|---|---|---|---|
| Austria_24 | dfs + path_sdp | 2.7 | 1.4 | 0.8 | 0.6 | 4.5× |
| Austria_24 | dfs + decision_tree + cut_disjoint | 6.0 | 3.2 | 1.9 | 1.3 | 4.6× |
| Austria_24 | dfs + combination_bits | 25.6 | 13.3 | 9.1 | 6.1 | 4.2× |
| Sweden | dfs + path_sdp | 4.0 | 2.6 | 1.2 | 0.9 | 4.4× |
| Sweden | dfs + decision_tree + cut_disjoint | 62.3 | 48.4 | 16.3 | 9.3 | 6.7× |
| Sweden | dfs + combination_bits | 396.9 | 238.5 | 115.2 | 73.0 | 5.4× |

浏览器 Worker 池（5b）：
- 缓存上限：每个 Worker 里每张图（原图、链路图各算一张）最多存 500 000 个路集和割集，prepared 不计入。超出时删掉最久没用的节点对。运行一对、读取它的集合都算一次使用，`reevaluate` 不算。刚算完的那一对不会被删，即使它一对就超过上限。core 新增 `Cache::pair_sets`、`Cache::remove_pair`。
- Worker 数：默认 min(CPU 核数 − 1, 8)，至少 1 个；`?workers=N` 可以指定。
- 分配（`web/src/pool.ts`）：每个 Worker 有一个自己的队列，另外有一个新节点对的共享队列。Worker 先取自己的队列，再取共享队列，都空了就从最长的别人队列的末尾拿一对，这一对的归属随之转给它。
- 路由：主线程记录"节点对 → 算过它的 Worker"。key 是原图或链路图加上节点对，不含算法，所以换割集算法时还能复用同一个 Worker 里的路集。`open` 时如果图指纹变了，就清空这张表。
- `reevaluate` 发给所有 Worker。一对被别的 Worker 拿走后，旧 Worker 的缓存里可能还有它，所以只保留归属 Worker 的结果，再按节点对排序。`sets` 发给归属 Worker，没有归属时发给第一个。
- 取消：不再分配新的节点对；正在算的 Worker 有 1 秒把手上那一对算完，缓存因此保留。1 秒后还没算完的 Worker 才 terminate 并重启，同时删掉它的归属、重新 `open`。Worker 在算一对的过程中收不到消息，只能这样处理。
- 计时：缓存命中的阶段不计时间，汇总里会标出有多少对用了缓存。用到缓存时，挂钟时间不能当 benchmark；正式的性能数据用 CLI 测。
- 测试：vitest 用假 Worker 测 `Pool`，CI 新增 `web` job 运行 `npm test`。端到端测试用 playwright：Germany_17 上 1 个和 4 个 Worker 的 136 行结果一致；Sweden 计算中途取消，已算完的节点对都还能重新评估。

推迟：
- 5c、5d（正式界面）：等用户设计好界面再做。
- 每个节点、每条边用拓扑文件里自己的 prob。
- path_sdp 二分查找、`prepare` 不克隆路集、AbsorbList 优化：会让算法比 C++ 原版快，按上面的原则不做。
- 割集方法在链路图上的性能：同上，不做。
- path_sdp 并行版（C++ `toSDPSetParallel`）：如果做，就作为单独的算法加进注册表，用户可以和串行版比较。
- wasm 链路图 `Layer` 第一次用到时才建、`verify --max-terms`、`Topology` 写出 JSON。
- code review 提出、暂不处理的几项：
  - prepared 不计入缓存上限。这是 5b 设计时定的，淘汰节点对时 prepared 也一起删掉。
  - 每次 `record` 都要扫一遍整个缓存来统计这对的集合数，淘汰时也要线性找最旧的一对，所以总量是节点对数的平方。内置拓扑最多 1431 对，影响不大。
  - 一对被别的 Worker 拿走后，旧 Worker 的缓存里还留着它，`reevaluate` 会多算一次然后丢掉结果。只有队尾被拿走的几对会这样。

## D40 阶段 6（剩余后端）实现中定下的细节（已定，2026-11-19）

用拓扑文件里的概率（`file` 场景）：
- io 新增 `Prob`：`Uniform(p)` 是所有节点（或所有链路）都取 p，`File` 是每个节点（或链路）取拓扑文件里自己的 `prob`，文件里没写时是 1。
- 节点：每个场景是一个 `Prob`。CLI 写 `--p 0.9,file`；Engine 的 `probs` 每一项是数字或 `"file"`。
- 链路：只有一个设置，对所有场景都一样。CLI `--link-prob 0.99` 或 `--link-prob file`；Engine 的 `linkProb` 是数字或 `"file"`；不给时链路不故障。
- 结果 CSV 的列名用 `Prob` 的文字形式，所以 file 场景的列叫 `file Availability`。
- demo 页面的两个输入框接受 `file`，界面不另做。

`Topology` 写出 JSON：
- `Topology::to_json()` 总是写 version 1、label、每个节点和边的 prob；坐标只在有时才写；边的 source、target 写成节点的字符串 id。写出再读回，指纹、节点、边都不变，8 个参考拓扑都测过。
- Engine 暂不加导出方法，等正式界面需要保存拓扑时再加。

wasm 链路图 `Layer`：
- `Session` 的链路图 `Layer` 第一次在链路故障时算一对才建。没建之前 `reevaluate` 返回空，`sets` 返回空，都不会建它。

`path_sdp_parallel`（C++ `toSDPSetParallel`）：
- 作为单独的算法加进注册表，只在 `parallel` feature 下注册，所以只有 CLI 有，浏览器没有（architecture 3.4）。
- 串行版的循环体提成 `path_products`，串行版和并行版共用。并行版用 rayon 算每条路径的乘积，再按路径顺序合并，结果和 `path_sdp` 逐位相同。和 C++ 一样，少于 200 条路径时走串行版。
- 项数上限（`max_terms`）：各线程共用一个计数器，每算完一条路径就把乘积数加进去并检查总数，所以超限后很快就停，不会等全部路径算完。CLI 不设这个上限。
- 参考拓扑一对最多 22 条路径，所以测试用 3×8（190 条，走串行）和 3×9（403 条，走并行）的网格。内置大拓扑里有很多节点对超过 200 条：Germany_50 1131/1225 对，pioro40 583/780，india35 316/595，janos-us-ca 229/741。
- 实测（release，本机 8 核，p = 0.9）：

| 情况 | path_sdp | path_sdp_parallel |
|---|---|---|
| 单对 janos-us-ca 2→19（950 条路径），prepare + evaluate | 约 170 ms | 约 56 ms |
| 单对 india35 0→13（1186 条路径），prepare + evaluate | 约 195 ms | 约 68 ms |
| janos-us-ca 全部 741 对总时间，`--threads 1` | 7.32 s | 7.36 s |
| janos-us-ca 全部 741 对总时间，`--threads 8` | 1.25 s | 1.39 s |

- 也就是说它只适合单独算一个大节点对；节点对已经并行时它没有好处。C++ 里 `evalAvailParallel` 也不和按节点对并行一起用。

code review（`c14517e..3ad0c07`）后修改：
- `Prob` 新增 `checked()`。CLI 在解析参数时就检查 p 是否在 [0, 1] 内，报错会指明是哪个参数，也不会先建好链路图再报错；Engine 在没有节点场景时也会检查 `linkProb`。
- `load` 换成另一张图时丢掉链路图 `Layer`，等下次链路故障时再建；同一张图时保留它的缓存。
- `sets` 先检查算法方案，再看链路图建了没有，所以方案不对时总会报错。
- 不改：wasm 的 `Prob` 和 io 的 `Prob` 是两份。合成一份的话，io 就要依赖 tsify。

不做：
- `verify --max-terms`：价值低。
- 缓存计数和淘汰的复杂度是节点对数的平方（D39）：只有要支持很大的拓扑时才需要。
- ~~CLI 只算一个节点对的参数（如 `--pair`）：等真要做单对比较时再加。~~ 已作废：D41 改为子命令直接接受节点对。

---

## D41 CLI 面向新用户重新设计（已定，2026-12-15）

起因：用户以新用户身份看 README，发现命令太长、看不懂，查 Germany_17 0→16 的割集要先算全部节点对再从文件里找。先理清 user stories，再改 CLI。取代 D33，也推翻了 D40 里"不做 `--pair`"那条。

用户和分工：
- 主要用户是做网络可靠性研究的人（懂路集、割集、可用度，不懂 Rust），也照顾只想要一个可用度数字的运维人员：不选算法也能算出结果。
- CLI 负责：终端里快速查一两对、整个拓扑批量算并导出 CSV、比较算法耗时。NetworkX、pickle 交给以后的 Python 包；拓扑管理和可视化交给网页。

user stories（编号对应 pyrbd-suite 功能对照表）：
- 要做：查一对的路集、割集、可用度（1–3）；全部节点对的可用度（4）；比较算法和 benchmark（5、17，合成 `bench`）；并行（6）；每个节点自己的概率（7，改拓扑 JSON 的 `prob` 再用 `--p file`，不加参数）；链路故障（8）；读写拓扑 JSON（12）；导出、导入集合（13、14）；`verify`、`algorithms`（18、19）；内置示例拓扑；不装 Rust 也能用。
- 不做：布尔表达式（9，暂时不做）；debug 输出（10）；pickle 和 NetworkX（11、16，交给 Python 包）；拓扑管理（15，属于服务器和网页）。

命令：

```
netavail paths  <topo> [SRC DST] [--algo ID]
netavail cuts   <topo> [SRC DST] [--algo ID]
netavail avail  <topo> [SRC DST] [--algo ID] [--cut-algo ID] [--p ...] [--link-prob ...]
                                 [--sets DIR] [--save-sets DIR]
netavail bench  <topo> --algo a,b,c [--repeat N] [--out times.csv]
netavail algorithms
netavail topologies
netavail verify <topo> <参考答案目录>      # 在 -h 里隐藏
```

- 删掉 `run`。不写节点对就是全部节点对（i < j）。`--threads`、`--out` 保留，含义不变。
- `--algo` 选本子命令那一步的算法。默认：路集 `dfs`，割集 `decision_tree`，可用度 `path_sdp`。`avail` 用到割集的算法（`cut_disjoint`）时，割集默认 `decision_tree`，可以用 `--cut-algo` 换。可选值看 `netavail algorithms`。
- `--p` 默认仍是 `0.9,0.99,0.999,0.9999`；`--link-prob` 不变。
- 节点：输入和输出都用拓扑 JSON 里的 `id`（现在输出的是内部编号，示例拓扑里两者恰好相同）。输入找不到 id 时按 `label` 找，还找不到就报错并列出可选节点。
- 输出：查一对时打印给人看的文本（一行一个集合，最后一行写总数）；全部节点对时输出 CSV，默认到 stdout，`--out` 写文件；`paths`、`cuts` 的 CSV 用参考答案格式（`source,target,mincutsets,length` 等）。暂不做 JSON 输出。
- 耗时：普通命令在 stderr 打印一行总耗时（如 `136 pairs in 0.8 ms`），不混进 CSV。`bench` 在终端打印每个算法的汇总（总耗时、各阶段耗时、结果是否一致），`--repeat N` 取最快一次，`--out` 写每个节点对、每个阶段的耗时 CSV（原来 `run` 的那种）。`avail` 一次只用一个算法。
- 集合：`--save-sets DIR` 导出，格式同原来的 `--sets-dir`（参考答案格式 + `meta.json`）；`avail --sets DIR` 读入导出的路集或割集，跳过求集合，直接算可用度。

内置示例拓扑：
- 把 `web/public/topologies/` 的 16 个拓扑（共 148 KB）编进程序。`<topo>` 是存在的文件路径时读文件，否则当作内置示例名。用户自己的 JSON 放哪里都行。
- `netavail topologies` 列出示例和来源，README 也写一节。来源以 Fast-MCS 论文（arXiv:2602.16686）Table I 为准：
  - SNDlib（S. Orlowski et al., "SNDlib 1.0—Survivable Network Design Library", Networks 55(3), 2010）：Germany_17、polska、Nobel_EU；表外的 dfn-bwin、Germany_50、zib54 用户已在 SNDlib 核对。
  - Internet Topology Zoo（S. Knight et al., IEEE JSAC 29(9), 2011）：Abilene、HiberniaUk。
  - S. K. Patri, Physical Network Information, github.com/SaiPatri/PhyNWInfo：Spain、USA_26、Austria_24、Sweden、Norway、india35、janos-us-ca、pioro40。

安装和文档：
- 打 git tag（如 `v0.1.0`）时由 GitHub Actions 编译 Linux、macOS、Windows 版本发布到 Releases；README 第一步是下载，`cargo install --git` 作为另一种方式。
- README 重写顺序：安装、三四个常用例子、示例拓扑和来源、拓扑 JSON 格式、开发者章节（`cargo`、`verify`）。
- 帮助文字改成新用户看得懂的话：每个参数说清是什么、能填什么。

实现顺序（每步单独提交）：拆子命令和单对查询 → 内置示例 → `bench` → README → Releases。

---

## 尚未决定

1. Python API 完全照搬，还是借机整理（做 Python 绑定时再定）。
2. 最低支持的 Python 版本（建议 3.9+）。
