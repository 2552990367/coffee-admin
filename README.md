# 日出咖啡馆管理平台 · WorkBuddy 复刻交接

解压后在本目录运行 python -m http.server 8077 --bind 127.0.0.1 --directory public ，浏览器访问 http://127.0.0.1:8077/coffe/ 。不要直接双击 HTML。也可使用任意静态服务器，以 public 为根。预览请用独立浏览器配置，数据保存在该浏览器，勿放真实数据。

来源：https://maidaguo.com/coffe/ 。online-sha256.txt 记录下载的 73 个原始公开文件的哈希（脱敏前）。11 个页面位于 public/coffe，依赖和中英文识别模型位于 public/vendor。保留原目录拼写、页面入口及脚本顺序。templates 是按项目模板清空示例后的副本。店庆中的示例值仅用于展示，非真实经营结论。部分年份和营销文案为固定内容。

## 从预览切换到新站
1. 单独新建 Supabase 项目。database/rebuild.sql 按前端调用重建，非线上数据库导出，未在云端实跑。仅用于全新空库。关闭公开注册，邀请员工，在服务端为授权用户设置 app_metadata.coffee_staff=true，刷新登录会话。按实际岗位再细分权限。
2. 在 public/coffe/config.js 填新项目 COFFEE_URL 和 COFFEE_PUBLIC_KEY（仅可公开的发布密钥），利用 CoffeeDB.client.auth 增加员工登录、退出和页面访问控制，登录后再加载业务页。不要放服务端密钥。角色权限按新站单独配置。先用假数据核验 CRUD、缓存、导入和刷新。replace 系列操作会覆盖整表，先备份。
3. 报表数据结构见 database/report-fields.json；public/coffe/data 下只保留空结构，原有订单、会员、卡券等真实数据不交付。请自行生成虚拟数据，真实报表改从受权限保护的接口读取，不能直接放进公开目录。店庆页另需替换固定指标。
4. 访客统计为工作区配套实现，非线上服务端快照。若需要，按 Cloudflare Pages Functions 方式部署 functions/api/visit-track.js，使用独立 D1，执行 cloudflare/d1/visitor_analytics.sql，绑定 VISITOR_DB；完成隐私告知和同意机制后才启用 COFFEE_TRACKING。默认关闭。
5. 已做隔离浏览器页面加载检查；未验证新云库、访客服务、真实数据计算或 OCR 全流程。此包不是生产服务器镜像。

## 本地复刻与验收记录（当前状态：本地运行，未部署）
- 启动地址：`http://127.0.0.1:8077/coffe/`（以 `public` 为根目录，`python3 -m http.server 8077 --bind 127.0.0.1 --directory public`）。
- 11 个 HTML 页面全部按原压缩包恢复，保留原菜单、字体布局、表格、图表、弹窗、筛选联动与各子页 URL；脚本引用顺序与资源目录拼写不变。仅做两项无视觉影响的文件修复：修正 2 个模板文件名编码导致的 404、补充 favicon 消除 404。
- `coffee-database.js` 将侧边栏动态菜单补齐逻辑移到本地预览模式的 return 之前，使原包自带的导航补全机制在本地模式同样生效（未改动各页静态菜单）。
- `config.js` 本地预览模式新增首次访问演示数据种子（材料 20、单品 14、支出 260、销量 432），仅在对应 localStorage 键不存在时写入；提供 `CoffeeDB.resetPreview()` / `CoffeeDB.clearPreview()` 用于恢复演示数据或验证空状态。
- `public/coffe/data/*.json` 按 `database/report-fields.json` 填充**全部虚拟演示数据**（订单 520、优惠券订单 220、充值 168、咖啡卡 96 等），仅用于功能演示与验收，非真实经营数据；上线前须清空并改由受权限保护的接口读取。材料与配方单位严格遵循原包白名单「克、毫升、份、个、片、勺」。
- 验收清单：11 页零脚本/资源报错；材料与单品新增、修改、删除及刷新持久化；支出新增与明细编辑入口；支出类型新增与删除；Excel 模板批量导入；优惠券/订单/充值/咖啡卡/销量/采购筛选联动；订单明细弹窗、客户详情弹窗、店庆年份切换；成本与支出类型空状态与演示数据恢复；中文票据 OCR 实测识别成功，均通过。
- OCR 修复（免费本地方案，无第三方密钥）：补齐 `public/vendor/tesseract-v601` 缺失的 4 个 `*.wasm.js` 胶水文件，在 `purchase-analysis.js` 的 `Tesseract.createWorker` 中增加 `workerBlobURL:false` 修正 Worker 相对路径，并让 Worker 及其内部 `importScripts`/`fetch`/`XMLHttpRequest` 请求透传分享链接的 `sharecode` 参数（`config.js` 缓存分享凭据、`worker.min.js` 顶部注入透传补丁），解决线上分享链接网关 403 导致的 `importScripts` 加载失败。实测中文小票识别成功，可拆出商品明细并提示待核对行，票据不离开浏览器。
- 原包已知事项：充值分析页侧边栏原本为空、部分分析页未加载动态菜单脚本；报表未提供导出按钮；采购页在本地 `sunrise_expenses_2026_v5` 缓存或 `data/sample-expenses.json` 非空时会自动回填支出数据；访客统计未实跑（默认关闭）。
- 识别结果格式转换：`formatOcrProductText` 将 OCR 原文统一转成「`MM-DD : 合并连写版：商品名数量¥实付小计... 地址：… 合计：¥总额`」连写格式（无地址时省略地址段，赠品标注 `(赠品)¥0`，无法拆列的行保留在「待核对」区）；兼容百度返回的「名称数量(金额)」「名称数量¥金额」「名称 数量 单价 小计」等行格式，日期优先取票面日期否则取当日。`parseCompleteExpenseLine` 同步支持该格式直接解析导入：自动补齐日期、一级类型、渠道、采购人与门店，并把连写明细转换成原包括号金额语法拆出明细与分类；原包 7 字段粘贴格式保持兼容，`#`/`[待核对]` 行在解析时自动跳过。
- 云端免费 OCR（已接入并启用）：`server/` 为零第三方依赖的 Node.js 服务，托管 `public/` 静态页面并提供 `POST /api/ocr`、`GET /api/ocr/config`、`GET /health`、`GET /ready`。密钥保存在服务端 `.env`（已加入 `.gitignore`，权限 600），绝不进入前端；默认调用百度「通用文字识别（高精度含位置版）」`accurate`，按坐标排序合并行后交给原包 `formatOcrProductText` 拆列。策略为「云端优先、失败自动回退本地 Tesseract」；免费额度用尽、授权失败或网络异常时均自动回退，页面设计与交互不变。百度实名认证后免费额度：高精度含位置版个人 500 次/月、企业 1,000 次/月；高精度版（`BAIDU_OCR_ENDPOINT=accurate_basic`）个人 1,000 次/月、企业 2,000 次/月。成功与失败调用均消耗免费测试资源。线上中文小票实测：云端 3 条商品全部准确识别，约 7 秒完成，日志无密钥或图片内容泄露。
- 启动方式：在 `/workspace/coffee-admin` 下执行 `npm start`（默认监听 `$PORT` 或 3000，绑定 0.0.0.0）。如需更换密钥或模型，编辑服务端 `.env` 后重启服务生效；占位值会被视为未配置并自动回退本地。
- 待接入事项（需用户确认后再进行）：独立 Supabase 项目与员工登录鉴权（`database/rebuild.sql` + `config.js` 的 `COFFEE_URL` / `COFFEE_PUBLIC_KEY`）、受权限保护的报表接口、访客统计服务、报表导出、库存管理模块。

## 真实业务数据导入（已导入独立数据库）
- 数据来源：`Sunrise-live-private-0is3Rx-WorkBuddy.zip`（授权原值导出，含顾客个人信息，仅限授权人员使用；未连接原线上库，未自动上传或部署原始 JSON）。
- 独立数据库：`private/coffee.db`（SQLite，不在 `public/` 下、静态服务无法访问，已加入 `.gitignore`）。导入脚本 `scripts/import-real-data.js` 严格按 `manifest.json` 校验条数与 ID 唯一性、按父类到子类顺序写入支出类型、单事务提交并保留原字段/原 ID/父子关系/`created_at`/`updated_at`。
- 核对结果（`private/import-audit.json`）：材料 9、单品 1、支出 1,790（合计 ¥293,210.42）、支出类型 108（一级 9 / 二级 27 / 三级 72，无孤儿节点）、销量 3,977（销售金额 ¥519,506.42、净额 ¥517,678.80）；报表 8 份：咖啡卡 51、优惠券订单 984 / 顾客 390、订单明细 29,323 / 客户 6,035 / 客群 9,604 / 分组 42、充值 505、支出报表 2,947、销量报表 3,977。报表与业务表存在重叠，未合并累加；`purchase-analysis.js` 的支出明细读取业务表，其他报表页读取对应原值报表。
- 访问控制：`GET /api/auth/me`、`POST /api/auth/login`、`POST /api/auth/logout` 使用服务端环境变量 `COFFEE_ADMIN_USER` / `COFFEE_ADMIN_PASSWORD`（scrypt 哈希 + HttpOnly SameSite Cookie 会话 + 登录限流），账号密码仅存于服务端 `.env`。所有真实数据接口 `/api/data/*`、`/api/reports/*` 均需登录，未登录返回 401；`public/coffe/data/*.json` 仍为虚拟演示数据。
- 前端适配：`public/coffe/real-data-client.js` 由全部 11 个页面在 `config.js` 之前加载，只切换数据来源与登录浮层，不改页面设计、菜单和业务逻辑；自动为接口附加线上预览所需的 `sharecode`；登录浮层提供「仅查看演示数据」入口，访问 `?logout=1` 可退出登录。
- 验收：本地与线上 11 页零脚本/资源报错；登录后首页显示 1 个单品、1,790 条支出、4 家门店，咖啡卡 51 条、充值 505 条、采购页默认筛选支出 ¥14,264.57 / 60 条；新增与删除支出写回 SQLite 成功；未登录访问报表返回 401；`/private/coffee.db` 静态访问返回 404；退出登录与演示模式切换正常；百度 OCR 与识别格式转换保持可用。
- 重新导入：`node scripts/import-real-data.js --source <解压目录>`（自动备份既有数据库到 `private/backups/`）。关闭真实数据接口：在 `.env` 设置 `COFFEE_REAL_DATA_ENABLED=false` 并重启。HTTPS 部署时设置 `COOKIE_SECURE=true`。

## 订单/账单截图结构化提取规格（已按新规更新）
- 新增 `public/coffe/ocr-order-formatter.js`，`purchase-analysis.js` 的 `formatOcrProductText` 委托其执行；云端 `server/baidu-ocr-service.js` 与本地 `recognizeByLocal` 均按「===== 图片 N =====」保留图片边界，使多图可按订单切分。
- 订单切分：连续商品页 + 合计/实付页 = 1 单；合计/总计/实付页结束上一笔，下一张新商品页为新单；订单号或明确日期变化也触发切分。同单重复商品只保留一次，跨页重复以结算页数量与最终价为权威；正装与 `(赠品)` 分别保留。
- 输出严格一行一笔：`日期或时间 : 合并连写版：商品数量单位¥小计... 地址：地址 收货人/电话 合计：¥实付总额`，商品之间直接连写无分隔符；日期优先明确日期 MM-DD，其次顶部 HH:MM，否则「截图未显示」；地址跨页补全，缺失写「截图未显示」；合计取最终实付（含包装费/运费/优惠后的数），不取商品总额，重量误差退款不二次扣减。
- 特殊单：跑腿单写「跑腿订单（无商品明细）」并列取件/收件地址与实付款；运费/物业等凭证写项目名 + 金额；未结算写「截图未显示总计（未结算）」；明细截断在行尾标注「注：共X件，截图仅显示部分明细」；不输出其他分析行。
- 导入兼容：`parseCompleteExpenseLine` 与 `parseBulkItemDetails` 同步适配新格式（含「截图未显示」日期前缀、`(赠品)`、规格数字如 `1kg`），转换结果可直接解析导入批量支出。用户提供的三则示例逐字复现，浏览器端批量解析 3/3 通过。

## 每日出入库（新增菜单与页面）
- 视觉风格与其他页面完全统一：直接复用 `styles.css`、`coffee-card-analysis.css`、`cost-management.css` 的 `.page-head`、`.card-kpis`、`.panel`、`.toolbar`、`.table-card`、`.status`、`.manage-modal`、`.modal-form-grid` 等公共类，`daily-stock.css` 仅保留本页布局微调，不另起配色与组件体系。
- 全部页面侧边栏在「工作台」下方新增「▤　每日出入库」入口（`daily-stock.html`），原设计与其他菜单不变。
- 表格字段严格对齐进销存明细查询统计表：日期、入库/出库、产品编码、产品名称、规格型号、单位、数量、单价、金额、收货人；顶部展示今日入库数、今日出库数、本月入库数、本月出库数（含金额）及单位名称/当前日期；支持日期/类型/关键词筛选、CSV 导出、编辑与删除。
- 语音与一句话录入：`public/coffe/daily-stock-parser.js` 解析日期（今天/昨天/前天/MM-DD/YYYY-MM-DD）、出入库方向、产品名、编码、规格、单位、数量、单价、金额、收货人，自动从历史记录/材料/单品补全编码、规格、单位与单价，支持换行或分号一次录多笔，录入后可直接「撤销本次录入」；`daily-stock.js` 接入浏览器 Web Speech API（zh-CN），不支持时提示改用文字或新增表单。
- 新增表单支持数量×单价自动计算金额，可手动覆盖。
- 数据持久化：独立库 `private/coffee.db` 新增 `coffee_stock_movements` 表，通过受登录保护的 `/api/data/table/StockMovements` 与 `/api/data/mutate`（`upsertStockMovements` / `removeStockMovement`）读写；演示模式用 `localStorage` 独立存储。预置截图中的「2026-12-30 入库 鲜牛奶 20瓶 950ml ¥6.95 合计¥139 吕庆庆」一条，可编辑或删除。
- 同步修复 `public/coffe/real-data-client.js` 写操作后缓存未刷新的问题（每次 `loadBootstrap()` 同步缓存），避免新增/删除后表格不更新。
