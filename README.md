# 象棋智教 (Xiangqi-Claw)

中国象棋智能教学平台 —— 通过 Pikafish 引擎分析和 AI 教练的自然语言解释，帮助你理解每一步棋的好坏，快速提升象棋水平。

![主界面](asset/main-ui.png)

## 功能特性

### 交互式棋盘
- **拖拽走棋** — 直接拖动棋子到目标位置，实时显示合法走法提示
- **文字输入** — 支持标准中文记谱法（如"炮二平五"、"马八进七"）和自然语言描述（如"把右边的马跳出来"）
- **语音输入** — 使用浏览器语音识别（Web Speech API，中文），说出走法即可走棋

### 引擎分析
- 基于 **Pikafish** (UCI 协议) 实时评估局面
- 显示评分（分数 / 胜率）、最佳着法和主要变化线
- 引擎分析结果以**中文记谱法**展示（非 UCI 格式），方便阅读

### AI 教练
- 基于大模型（DeepSeek）的自然语言教学解释，对话式交互
- 内置快捷问题：当前谁优势 / 我该怎么走 / 可以绝杀吗（引擎算杀）
- 引擎验证结果（评分、变化线）+ AI 教练通俗解读
- 支持多轮对话，换局面自动切换上下文
- AI 教练始终从棋盘下方玩家的视角进行分析，语气友好，适合初学者

### 编辑棋局
- 从**任意局面**开始分析，无需从头下棋
- 可视化棋子拖放编辑器：选择棋子 → 点击棋盘放置
- 支持**导入/导出 FEN** 字符串
- 一键「清空棋盘」或「恢复初始局面」
- 自由设置走棋方（红方/黑方）

### 人机对战
- **四档难度**：入门 / 普通 / 困难 / 大师（不同搜索深度 + 概率选招，新手到高手都能找到合适的对手）
- 可自由选择电脑执红 / 执黑 / 双人对弈
- 长将规则：连续将军 5 次后禁止该着法，杜绝"一直跟着"的烂招

### 棋谱库
- 按**学习路径**分类：杀法（适情雅趣·卷一、四大名局）→ 中局（运子/兑换/谋子/弃子等战术）→ 布局（屏风马/顺炮/列炮/仙人指路/飞相等开局定式 + 布局陷阱）→ 残局（实用残局例胜例和定式）
- 全屏复盘界面：逐步播放（上一步/下一步/自动播放/进度条拖拽），同步显示**走棋记录**与**引擎实时分析**
- 点击任意一步可跳转并分析该局面

### 沙盘推演
- 自由控制红黑双方模拟走棋，随时回退/前进
- 引擎自动推演到终局，AI 教练的走法演示一键进入沙盘逐步播放

### 走棋提醒
- 开启后按引擎评分逐手分档：**最佳**（走出引擎首选，或分差在 ≤15 分搜索噪声内）／**好棋**（≤60 分）／**欠妥**（≤150 分）／**失误**（≤300 分）／**漏招**（>300 分），分档与智能复盘一致
- 只有**欠妥/失误/漏招**会在棋盘中央弹出提醒（最佳/好棋不弹窗打扰，仅在走棋记录里记徽章）；不设「妙手」档，最佳着法不算分差
- 绝杀、困毙、错失绝杀、被反杀等场景单独提示；适合对照学习：走完一步立即知道这步好不好

### 智能复盘
- 工具栏「📊 复盘」或终局卡「复盘本局」进入全屏复盘：引擎**逐手评分**自己的对局，输出**双方准确率**与五档质量（最佳/好棋/欠妥/失误/漏招）
- **关键手列表**：点击跳到该手之前的局面，棋盘箭头显示**最佳替代着法**，本手点评对比实战/最佳/差分
- 搜索深度可选（快速 8 / 标准 12 / 精细 16）；分析中显示真实已用时，可随时取消；超过 120 手的长局先复盘前 120 手

### 棋盘主题
- 多款经典主题：**经典木纹 / 翡翠丝绒（墨绿绒布）/ 乌檀鎏金（古风深色）**，棋盘子力、纹理、河界风格统一可换

### 终局展示
- 落子动画与绝杀特效播完后，棋盘中央弹出**胜负卡**：胜方棋子徽章 + 粒子爆开 + 渐变发光标题 +「复盘本局」/「再开一局」
- 随胜方配色（红胜朱砂 / 黑胜黛蓝 / 和棋鎏金）

### 其他功能
- **翻转棋盘** — 切换红方/黑方在下方的视角
- **走棋历史** — 完整的走棋记录，可点击回到任意历史局面
- **新局** — 一键重新开始
- **响应式布局** — PC 平滑压缩（700px 以上保持双栏）、手机端底部 Tab 导航；顶栏「棋盘大屏」开关可随时切换单栏全屏
- **棋谱库全屏界面** — 独立页面浏览复盘，返回时自动恢复原对局

## 技术栈

| 层 | 技术 |
|---|------|
| 前端 | React 19 + TypeScript + Vite |
| 后端 | Python / FastAPI |
| 引擎 | Pikafish (UCI 协议) |
| AI | 大模型接口（默认 DeepSeek，OpenAI 兼容协议） |
| 实时通信 | WebSocket |

## 本地部署

### 前置要求

- **Python 3.8+**
- **Node.js 20.19+ 或 22.12+** 和 npm
- **C++ 编译器**（用于编译 Pikafish，如 g++ 或 clang++）
- **大模型 API Key**（用于 AI 教练功能，如 DeepSeek）

### 第 1 步：克隆项目

```bash
git clone <repo-url>
cd Xiangqi-Claw
```

### 第 2 步：编译 Pikafish 引擎

```bash
cd Pikafish/src
make -j$(nproc) build ARCH=x86-64-modern
cd ../..
```

编译成功后会在 `Pikafish/src/` 目录下生成 `pikafish` 可执行文件。

> **提示**：如果你的 CPU 不支持 `x86-64-modern`，可改用 `x86-64` 或其他架构。运行 `make help` 查看所有可用选项。

### 第 3 步：安装并启动后端

```bash
# 创建隔离环境并安装 Python 依赖
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt

# 设置大模型 API Key（AI 教练功能必需，以 DeepSeek 为例）
export OPENAI_API_KEY="sk-your-deepseek-key"

# 可选：自定义模型与接口地址（默认即 DeepSeek）
# export LLM_MODEL="deepseek-chat"
# export LLM_BASE_URL="https://api.deepseek.com"

# 从项目根目录启动后端服务
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

后端默认在 `http://127.0.0.1:8000` 运行。

### 第 4 步：安装并启动前端

打开一个新的终端窗口：

```bash
cd frontend
npm install
npm run dev
```

### 第 5 步：开始使用

打开浏览器访问 **http://localhost:48576**

前端开发服务器已配置自动代理，会将 `/api` 和 `/ws` 请求转发到后端，无需额外配置。

### 单端口运行

生产模式只需启动后端。先构建前端，再由 FastAPI 在同一端口提供静态页面、REST 和 WebSocket：

```bash
cd frontend && npm run build && cd ..
.venv/bin/python -m uvicorn backend.main:app --host 0.0.0.0 --port 48576
```

访问 **http://localhost:48576**。此模式不要再同时启动占用同一端口的 Vite 开发服务器。

## 项目结构

```
Xiangqi-Claw/
├── Pikafish/                  # Pikafish 引擎源码
├── backend/
│   ├── main.py                # FastAPI 入口
│   ├── engine/                # 引擎通信
│   │   ├── manager.py         # Pikafish 异步进程管理
│   │   ├── uci.py             # UCI 协议命令
│   │   └── analysis.py        # 分析结果解析
│   ├── services/              # 业务逻辑
│   │   ├── openai_client.py   # 大模型客户端配置（DeepSeek，OpenAI 兼容）
│   │   ├── llm.py             # AI 教学解释生成
│   │   ├── move_parser.py     # 中文记谱法/自然语言解析
│   │   └── puzzle.py          # 练习题管理
│   ├── models/schemas.py      # 数据模型
│   └── routers/               # API 路由
│       ├── game.py            # 游戏状态与走法解析
│       ├── analysis.py        # 引擎分析（REST + WebSocket）
│       ├── review.py          # 复盘分析
│       └── puzzle.py          # 练习题
├── frontend/
│   ├── src/
│   │   ├── App.tsx            # 主应用组件
│   │   ├── components/        # React 组件
│   │   │   ├── Board/         # SVG 交互式棋盘
│   │   │   ├── BoardEditor/   # 棋局编辑器
│   │   │   ├── AnalysisPanel/ # 引擎分析 + 实时胜率面板
│   │   │   ├── CoachPanel/    # AI 教练对话面板
│   │   │   ├── MoveHistory/   # 走棋记录
│   │   │   ├── VsComputerDialog/ # 人机对战设置
│   │   │   ├── BoardThemeDialog/ # 棋盘样式
│   │   │   └── BoardEffect/   # 吃子/将军/绝杀特效
│   │   ├── hooks/             # React Hooks
│   │   │   ├── useGame.ts     # 游戏状态管理
│   │   │   └── useEngine.ts   # WebSocket 引擎通信
│   │   └── lib/               # 核心库
│   │       ├── xiangqi.ts     # 象棋规则引擎
│   │       ├── fen.ts         # FEN 解析/生成
│   │       ├── boardThemes.ts # 棋盘主题
│   │       └── notation.ts    # 中文记谱法转换
│   └── package.json
└── README.md
```

## API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | 健康检查 |
| GET | `/api/game/starting-fen` | 获取初始 FEN |
| POST | `/api/game/parse-move` | 解析中文走法为 UCI |
| POST | `/api/analysis` | 引擎分析（同步） |
| POST | `/api/explain` | AI 教学解释 |
| WS | `/ws/analysis` | 实时引擎分析流 |

## 配置

| 环境变量 | 说明 | 默认值 |
|---------|------|--------|
| `OPENAI_API_KEY` | 大模型 API Key（DeepSeek 等，OpenAI 兼容） | 无（AI 教练功能必需） |
| `LLM_MODEL` | 大模型名称 | `deepseek-chat` |
| `LLM_BASE_URL` | 大模型接口地址 | `https://api.deepseek.com` |
| `PIKAFISH_PATH` | Pikafish 二进制路径 | `Pikafish/src/pikafish` |

## 许可证

本项目仅供学习和个人使用。Pikafish 引擎遵循其原始许可证。
