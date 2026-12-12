# 小程序「下载动作演示视频到相册」故障诊断报告

日期: 2026-12-12
范围: `fitness_wechat`(小程序) + `gfit-backend`(媒体服务)
状态: 取证完成 / 前后端修复已落盘 / 等待真机与微信后台确认

---

## 一、结论(先看这个)

**服务端返回的内容是正确的, 真正的问题在前端, 而且"只补一个后缀"解决不了。**

三层事实叠在一起:

1. `wx.downloadFile` 拿到的临时路径(`http://tmp/...`)**本身不带扩展名** —— 相册按扩展名识别文件类型, 于是存进去的文件"没有后缀", 点开打不开。
2. 之前的做法是**下载完一律改名 `.mp4`**。这在两种情况下会把垃圾/错容器塞进相册:
   - 服务端返回的是 **404 错误页**(库里 `video_name` 有 2674 条是字面量 `'NULL'`, 拼出来的 URL 是 `/exer_videos/NULL`) → 存进去的是一份 nginx 的 HTML 错误页;
   - 真实容器是 **webm / mov** → 硬改 `.mp4`, 相册按 mp4 解析 → 一样打不开。
3. 服务端这一侧**本来就返回对**: 200 + `Content-Type: video/mp4` + 真 ISO BMFF 文件头(24 个抽样文件全部一致)。

所以修复方向是: **按文件头字节判定真实容器 → 给对应扩展名 → 非视频内容直接拒绝入库**, 而不是猜后缀。

---

## 二、证据(原始输出)

### 2.1 正确的 URL —— 200 + video/mp4

```bash
$ curl -sI -L --max-time 40 "https://gfit.l2ee.top/exer_videos/01101201-Barbell-Standing-Reverse-Grip-Curl_Forearms.mp4"
HTTP/1.1 200 OK
Server: nginx/1.24.0
Date: Sat, 12 Dec 2026 03:14:46 GMT
Content-Type: video/mp4
Content-Length: 962490
Last-Modified: Sat, 21 Nov 2026 01:59:26 GMT
Connection: keep-alive
ETag: "6b00fafe-eafba"
Expires: Sat, 19 Dec 2026 03:14:46 GMT
Cache-Control: max-age=604800
Cache-Control: public, max-age=604800
Accept-Ranges: bytes
```

### 2.2 同一个路径去掉 `.mp4` —— 404 + nginx 的 HTML 页

```bash
$ curl -sI -L --max-time 30 "https://gfit.l2ee.top/exer_videos/01101201-Barbell-Standing-Reverse-Grip-Curl_Forearms"
HTTP/1.1 404 Not Found
Server: nginx/1.24.0
Date: Sat, 12 Dec 2026 03:14:46 GMT
Content-Type: text/html
Content-Length: 153
Connection: keep-alive
```

```bash
$ curl -s -L --max-time 30 "https://gfit.l2ee.top/exer_videos/01101201-Barbell-Standing-Reverse-Grip-Curl_Forearms" | xxd | head -6
00000000: 3c68 746d 6c3e 0d0a 3c68 6561 643e 3c74  <html>..<head><t
00000010: 6974 6c65 3e34 3034 204e 6f74 2046 6f75  itle>404 Not Fou
00000020: 6e64 3c2f 7469 746c 653e 3c2f 6865 6164  nd</title></head
00000030: 3e0d 0a3c 626f 6479 3e0d 0a3c 6365 6e74  >..<body>..<cent
00000040: 6572 3e3c 6831 3e34 3034 204e 6f74 2046  er><h1>404 Not F
00000050: 6f75 6e64 3c2f 6831 3e3c 2f63 656e 7465  ound</h1></cente
```

### 2.3 真实 mp4 文件头(前 64 字节)—— 是真 ISO BMFF, 不是 webm/mkv/HTML

```bash
$ curl -s -L --max-time 60 -o /tmp/vid_a.mp4 "https://gfit.l2ee.top/exer_videos/01101201-Barbell-Standing-Reverse-Grip-Curl_Forearms.mp4"
$ xxd -l 64 /tmp/vid_a.mp4
00000000: 0000 0020 6674 7970 6973 6f6d 0000 0200  ... ftypisom....
00000010: 6973 6f6d 6973 6f32 6176 6331 6d70 3431  isomiso2avc1mp41
00000020: 0000 1c7b 6d6f 6f76 0000 006c 6d76 6864  ...{moov...lmvhd
00000030: 0000 0000 0000 0000 0000 0000 0000 03e8  ................
```

`ftyp` + major brand `isom` + compatible brands `isom iso2 avc1 mp41` —— 标准 ISO BMFF。

```bash
$ ffprobe -v error -show_entries stream=codec_name,width,height,pix_fmt \
    -show_entries format=format_name,duration -of default=noprint_wrappers=1 /tmp/vid_a.mp4
codec_name=h264
width=960
height=540
pix_fmt=yuv420p
format_name=mov,mp4,m4a,3gp,3g2,mj2
duration=21.520000
```

### 2.4 占位素材名 `'NULL'` —— 同样是 404 + HTML

```bash
$ curl -sI -L --max-time 25 "https://gfit.l2ee.top/exer_videos/NULL"
HTTP/1.1 404 Not Found
Server: nginx/1.24.0
Date: Sat, 12 Dec 2026 03:14:50 GMT
Content-Type: text/html
```

### 2.5 批量抽样 —— 24 个不同来源的 `.mp4`, 结论一致

- 全部 `Content-Type: video/mp4`
- 全部魔数 `000000206674797069736f6d`(`ftypisom`)
- 全部无 3xx 重定向链(`curl -L` 直达 200)

### 2.6 鉴权链路 —— 不是问题

- `/api` RPC 层要 JWT(`Authorization: Bearer`), 但**媒体目录是 nginx 静态直出**, 不走 Nest 鉴权。
- `wx.downloadFile` 不支持自定义 header 这点**不影响**视频下载 —— 实测不带任何 header 即 200。

---

## 三、为什么"只补后缀"不够

| 服务端实际返回 | 旧做法(下载完改名 `.mp4`) | 结果 |
|---|---|---|
| 200 + 真 mp4 | tempFilePath 无后缀, 相册不认识类型 | **打不开**(本次反馈的主因) |
| 404 + nginx HTML 错误页(`video_name='NULL'` / 链接失效) | 改名 `.mp4` → 相册里一份"视频"其实是 HTML | **打不开**, 还往相册塞垃圾 |
| 200 + 真 webm / mov | 硬改 `.mp4` → 相册按 mp4 解析 | **打不开** |
| 200 + 真 mp4 | 改名 `.mp4` | 能播(唯一能播的分支) |

只有最后一格能播, 而且它靠的是"碰巧就是 mp4"。库里的 `video_name` 全部带 `.mp4` 后缀(抽样 160~168 条都是裸文件名如 `01101201-Barbell-Standing-Reverse-Grip-Curl_Forearms.mp4`), 但那是**导入时写死的**, 不是服务端校验过的 —— 后台上传接口只查扩展名白名单, 一个 HTML 页面改名成 `.mp4` 就能入库。

---

## 四、修复

### 4.1 前端(`fitness_wechat`)

工作树: `/Volumes/world/program/fitness_wechat/.worktrees/video-save-fix`, 分支 `fix/video-save-download`(基于 master `8eca4b1`)。
**未 commit、未 push、主目录未被改动。**

| 文件 | 改动 |
|---|---|
| `miniprogram/utils/video-save.js` | 整体重写。核心从"改名"改成"**按文件头魔数判定真实容器**":<br>· `detectVideoContainer(head)` → mp4 / mov / m4v / webm / mkv / ogv / avi, HTML 错误页与未知二进制单独识别<br>· `readHeadBytes()` 优先 `fs.open`+`fs.read`(只读 32 字节, 不把几十 MB 视频读进内存), 老基础库退回 `readFile`<br>· `copyToNamedFile()` 优先 `fs.copyFile`(不动源文件), **刻意不用** `fs.saveFile`(移动语义 + 目标存在即失败 1301005)与 `fs.rename`(部分 iOS 真机无写权限)<br>· `downloadVideo()` 用 `wx.downloadFile({filePath})` 直接落 `USER_DATA_PATH`(`.part` 中转名), 状态码非 200 直接 reject<br>· 素材名末段为 `NULL`/空 → **下载前就拒绝**, 不浪费一次流量<br>· 判定非视频 → reject, `errMsg = downloadVideo:fail content is not a video file`, **绝不写相册**<br>· 落盘名 `gfit_video_<ts>_<rand><真实扩展名>`; 存完相册立刻 `fs.unlink` 本地副本(用户目录配额有限) |
| `miniprogram/components/video-download-btn/index.js` | 错误分流从 4 类改为 **5 类**, 新增「服务端返回的不是视频(HTML 错误页/未知容器)」→ 弹 modal 显示 `VIDEO_SAVE_NOT_VIDEO`; 该分支刻意排在隐私授权拒绝之前 |
| `miniprogram/locales/zh.js` | 新增 `VIDEO_SAVE_NOT_VIDEO`: "服务器返回的不是视频文件(可能是链接失效), 请换个动作再试" |
| `miniprogram/locales/en.js` | 新增 `VIDEO_SAVE_NOT_VIDEO`: "The server did not return a video file (the link may be broken). Try another exercise." |
| `tools/check-video-save.js` | mock wx 增加虚拟文件系统 + `downloadFile` 的 `filePath` 支持; 断言用**真实字节**(真 mp4 头、EBML webm 头、nginx 404 页原文); 新增 1b~1g 七组断言: 容器判定 / mp4→.mp4 / webm→.webm(断言**没有**硬改成 .mp4) / HTML→拒绝且未存相册 / 未知二进制→拒绝 / `NULL`→未发起下载 |

### 4.2 后端(`gfit-backend`)

改动直接落主目录(`src/modules/admin/` 是未跟踪的新模块, 无法通过 worktree 携带)。
**未 commit、未 push、未连数据库、未执行任何 SQL 迁移。**

| 文件 | 改动 |
|---|---|
| `src/common/utils/media-container.ts`(新增) | 容器嗅探: 只看文件头字节判定真实容器 → `{kind, ext, mime, label}`; 覆盖 mp4 家族(major brand 区分 mp4/mov/m4v/3gp)、EBML(webm/mkv)、Ogg、AVI、FLV、MPEG-TS、PNG/JPEG/GIF/BMP/WebP/TIFF, 以及 HTML 错误页与纯文本; 附 `MEDIA_MIME_BY_EXT` 扩展名→Content-Type 表 |
| `src/modules/admin/admin-upload.service.ts` | 上传入库前**按真实字节**判定: 非视频内容一律拒绝入库; 落盘扩展名以**真实容器**为准(声明 `.mp4` 实为 webm → 落 `.webm`, 并打 warn 日志); 返回的 `contentType` 改用嗅探出的 MIME, 不用客户端声明的 `file.mimetype` |
| `src/modules/admin/admin.controller.ts` | `upload` 路由补 `FileTypeValidator`(按魔术字节)+ `MaxFileSizeValidator`; 白名单写 `quicktime` 而不是 `mov` —— file-type 对 QuickTime 返回的是 `video/quicktime`, 写成 `mov` 会把 `.mov` 素材全误杀 |
| `src/modules/upload/upload.service.ts` | 第三层校验: 真实容器 vs 声明 MIME 交叉核对, 不一致直接拒; 扩展名以真实容器为准; 落盘 `Content-Type` 用嗅探 MIME |
| `src/modules/upload/upload.controller.ts` | 同上, 白名单 `mov` → `quicktime`(修正 `.mov` 上传今天就被拒的问题) |
| `src/main.ts` | 静态媒体服务: 按扩展名给**确定的 Content-Type**(不再含糊成 octet-stream), 并带 `Content-Disposition: inline; filename="xxx.mp4"`(非 ASCII 文件名走 RFC 6266 的 `filename*=UTF-8''`); 保留 `X-Content-Type-Options: nosniff` |
| `scripts/check-media-container.ts`(新增) | 容器嗅探自检脚本, 用真实字节断言 |

> ⚠️ 生产环境媒体目录是 **nginx 静态直出**(`location / { alias /media/gift/; }`), 不是 `express.static`。
> `main.ts` 的改动只影响本机/自建部署; 生产的 `Content-Type` 来自 nginx 的 `mime.types`, 需要 nginx 侧确认(见第六节)。

---

## 五、自检输出(实际跑出来的)

### 前端

```bash
$ cd /Volumes/world/program/fitness_wechat/.worktrees/video-save-fix && node tools/check-video-save.js
════ 1b) 容器判定: mp4 / mov / webm 按真实字节给扩展名 ════
  ✅ mp4 文件头(ftyp+isom) → .mp4  {"kind":"video","ext":".mp4","mime":"video/mp4"}
  ✅ QuickTime 文件头(ftyp+qt) → .mov  {"kind":"video","ext":".mov","mime":"video/quicktime"}
  ✅ WebM 文件头(EBML 1a45dfa3) → .webm  {"kind":"video","ext":".webm","mime":"video/webm"}
  ✅ HTML 错误页 → 判定为 html(不是视频)  {"kind":"html"}
  ✅ 无法识别的二进制 → 判定为 unknown  {"kind":"unknown"}
════ 1d) 下载到 webm → 存相册的路径是 .webm(不是硬编码 .mp4) ════
  ✅ 存相册用的路径带 .webm  wxfile://usr/gfit_video_1797044520448_oi2lpy.webm
  ✅ 没有把 webm 硬改成 .mp4
════ 1e) 下载到 HTML 错误页 → 拒绝保存, 报错 ════
  ✅ 错误信息说明"不是视频文件"  downloadVideo:fail content is not a video file
  ✅ **没有**把垃圾存进相册  requirePrivacyAuthorize → downloadFile → onProgressUpdate
════ 1g) 占位素材名(NULL) → 不下载, 直接拒绝 ════
  ✅ 根本没有发起下载(省一次流量)

════ 结果: ✅ 81 通过 / ❌ 0 失败 ════
```

### 后端

```bash
$ cd /Volumes/world/program/gfit-backend && npx ts-node scripts/check-media-container.ts
════ 1) 视频容器判定 ════
  ✅ mp4 文件头(ftyp isom) → .mp4  {"kind":"video","ext":"mp4","mime":"video/mp4","label":"MP4 (ftyp isom)"}
  ✅ mp4 文件头(ftyp avc1) → .mp4  {"kind":"video","ext":"mp4","mime":"video/mp4","label":"MP4 (ftyp avc1)"}
  ✅ QuickTime 文件头(ftyp qt) → .mov  {"kind":"video","ext":"mov","mime":"video/quicktime","label":"QuickTime (ftyp qt  )"}
  ✅ WebM 文件头(EBML) → .webm  {"kind":"video","ext":"webm","mime":"video/webm","label":"WebM (EBML/docType webm)"}
════ 2) 非媒体内容必须被识别出来(否则会被存进相册) ════
  ✅ nginx 404 HTML 页 → html(不是视频)  {"kind":"html","label":"HTML 页面(多半是 404/错误页)"}
  ✅ 纯文本 → text(不是视频)  {"kind":"text","label":"纯文本(不是媒体文件)"}
  ✅ 未知二进制 → unknown(不是视频)  {"kind":"unknown","label":"未知二进制格式"}
  ✅ 数据不足 → unknown(不是视频)  {"kind":"unknown","label":"数据不足, 无法识别"}
════ 3) 图片容器判定 ════
  ✅ PNG → .png  {"kind":"image","ext":"png","mime":"image/png","label":"PNG"}
  ✅ JPEG → .jpg  {"kind":"image","ext":"jpg","mime":"image/jpeg","label":"JPEG"}
  ✅ GIF → .gif  {"kind":"image","ext":"gif","mime":"image/gif","label":"GIF"}

════ 结果: 11 通过 / 0 失败 ════
```

### TypeScript 编译

```bash
$ cd /Volumes/world/program/gfit-backend && npx tsc --noEmit -p tsconfig.json
(无输出, exit 0)
```

---

## 六、还需真机 / 微信后台确认的事项

| # | 事项 | 在哪确认 | 为什么要确认 |
|---|---|---|---|
| 1 | `https://gfit.l2ee.top` 是否已在 **downloadFile 合法域名**白名单 | 微信公众平台 → 开发管理 → 开发设置 → 服务器域名 | 没配的话真机直接 `downloadFile:fail url not in domain list`, 本地怎么测都测不出来 |
| 2 | 真机(iOS + Android)下载 → 存相册 → 点开能播 | 真机 | 这是本次问题的验收点 |
| 3 | iOS 相册对 `.webm` / `.mov` 容器的识别 | 真机 | `wx.saveVideoToPhotosAlbum` 官方只保证 **mp4**; 社区反馈 iOS 对 webm 会 `invalid video`。库里现有素材全是 mp4, 但后台上传允许 mov/webm —— 若真要传 webm, 相册侧可能打不开 |
| 4 | `wx.downloadFile` 的 `filePath` 参数在真机是否生效 | 真机 + 开发者工具 | 基础库 1.8.0 起支持, 但社区有反馈老版本不生效; 代码已做 `res.filePath \|\| res.tempFilePath` 双兜底, 需确认走的是哪条 |
| 5 | `fs.copyFile` / `fs.open`+`fs.read` 在真机的可用性与权限 | 真机 | 基础库 2.16.1 起支持 `copyFile`/`read`; 项目 `libVersion` 2.20.1 / 私有配置 3.15.2, 真机基础库若低于 2.16.1 会走 `readFile`+`writeFile` 兜底(整份视频进内存, 大文件有风险) |
| 6 | 生产 nginx 的 `mime.types` 是否覆盖 `.mp4/.mov/.webm` | 生产机 nginx 配置 | 生产 Content-Type 由 nginx 决定, 不由 `main.ts` 决定 |
| 7 | 存量数据清洗: 2674 条 `video_name='NULL'` + 426 条 `image_name='NULL'` | MySQL(SQL 迁移待定) | 现在前端会在下载前拒绝 `'NULL'`, 不再往相册塞垃圾; 但库里占位名应清理成 SQL NULL, 否则小程序端仍会渲染出下载按钮。本次**未连库、未执行任何迁移** |
| 8 | 上传侧新规则的联调 | 后台 admin | 后台上传现在会按真实容器定扩展名, 若历史素材里有"名字是 .mp4 内容是别的"的, 重新上传后文件名会变(如 `x.mp4` → `x.webm`), 需要 admin 侧同步 |

---

## 七、改动清单

**前端**(`/Volumes/world/program/fitness_wechat/.worktrees/video-save-fix`, 分支 `fix/video-save-download`, 未 commit):

```
 M miniprogram/components/video-download-btn/index.js
 M miniprogram/locales/en.js
 M miniprogram/locales/zh.js
 M miniprogram/utils/video-save.js
 M tools/check-video-save.js
```

**后端**(`/Volumes/world/program/gfit-backend`, main 分支工作区, 未 commit):

```
 M src/main.ts
 M src/modules/upload/upload.controller.ts
 M src/modules/upload/upload.service.ts
?? src/common/utils/media-container.ts      (新增)
?? scripts/check-media-container.ts          (新增)
?? src/modules/admin/                        (未跟踪模块, 内含 admin-upload.service.ts / admin.controller.ts 的改动)
```

**未做**: 任何 git 写操作(add/commit/checkout/stash/reset)、任何 push、任何数据库连接与 SQL 迁移。
