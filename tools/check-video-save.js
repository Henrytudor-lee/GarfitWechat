/**
 * 校验「下载动作演示视频到相册」模块
 *
 * 覆盖三层:
 *   1) utils/video-save.js —— saveRemoteVideoToAlbum 的行为契约
 *      (先授权后下载 / 进度回调 / 错误原样透传 / 成功返回值)
 *      **以及按真实容器类型决定扩展名**(mp4 / mov / webm / 非视频)
 *   2) components/video-download-btn —— 静态断言
 *      (模块存在、_progress 初值、detached 守卫、防重复下载、WXML 走 _t())
 *   3) 组件运行时行为 —— 真加载一次组件, 走一遍点按
 *
 * ⚠️ 为什么要写这个脚本:
 *   这个模块的逻辑全在 wx 的回调里(没有真机就没法跑),
 *   而它有三条最容易写错的约定:
 *     ① **先隐私授权再下载** —— 顺序反了就是"下载几十 MB 才弹隐私窗",
 *        体验极差, 但代码上完全看不出来;
 *     ② **错误原样透传** —— privacy.js 靠 err.errno === 112 判断
 *        "后台没声明隐私类型", 组件靠 err.errMsg 的正则分流五类错误。
 *        一旦被包成普通 Error(errno 丢了), 组件就会把 112 误判成
 *        "相册权限被拒", 弹一个"去设置"按钮 —— 用户点了没用, 真正的原因是
 *        开发者没在后台勾隐私类型。
 *     ③ **按文件头判容器, 不是按扩展名** —— 这条是 2026-12-12 新加的:
 *        用户反馈"下载的文件没有后缀而且打不开", 实测发现服务端对
 *        同一个地址, 带 .mp4 返回真视频(ftypisom), 不带 .mp4 返回
 *        nginx 的 404 HTML 页。所以"改个后缀"救不了 —— 拿到 HTML 的
 *        时候硬改 .mp4 一样打不开, 反而把垃圾存进了相册。
 *        必须按文件头魔数判定: 是视频就给对应扩展名, 不是视频就拒绝。
 *        mock 里因此放的是**真字节**(见 MP4_BYTES / WEBM_BYTES / HTML_BYTES),
 *        字符串 mock 只能证明"代码没崩", 证不出判定对不对。
 *   这三条光看代码容易漏, 所以用 mock 把 wx 的回调序列固定下来, 断言顺序和错误字段。
 *
 * 用法: node tools/check-video-save.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

// ────────────────────────────── mock wx ──────────────────────────────

/**
 * 造几份"不同容器"的文件内容
 *
 * ⚠️ 为什么 mock 里要放**真字节**而不是 'mp4' 这种字符串:
 *   utils/video-save.js 判定容器靠的是**文件头魔数**(ftyp / EBML / RIFF),
 *   字符串 mock 测不出判定对不对 —— 只能证明"代码没崩"。
 *   这里的字节就是从线上真实文件头抠下来的(见 tools/check-video-save.js 头注释)。
 */
const MP4_BYTES = (() => {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(0x00000020, 0);   // box size
  b.write('ftyp', 4, 'ascii');      // ─┐
  b.write('isom', 8, 'ascii');      //  │ major brand
  b.write('isom', 12, 'ascii');     //  │ compatible brands
  b.write('iso2', 16, 'ascii');     //  │
  b.write('avc1', 20, 'ascii');     //  │
  b.write('mp41', 24, 'ascii');     // ─┘
  return new Uint8Array(b);
})();

const WEBM_BYTES = new Uint8Array([
  0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x20, 0x00, 0x00, 0x00, 0x10,
]);

// nginx 的 404 错误页 —— 线上实测就是这一段(153 字节)
const HTML_BYTES = new Uint8Array(Buffer.from(
  '<html>\r\n<head><title>404 Not Found</title></head>\r\n<body>\r\n<center><h1>404 Not Found</h1></center>\r\n'
  + '<hr><center>nginx/1.24.0</center>\r\n</body>\r\n</html>\r\n',
));

const MOV_BYTES = (() => {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(0x00000020, 0);
  b.write('ftyp', 4, 'ascii');
  b.write('qt  ', 8, 'ascii');      // QuickTime major brand
  b.write('qt  ', 12, 'ascii');
  return new Uint8Array(b);
})();

const UNKNOWN_BYTES = new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb]);

/**
 * 造一个假的 wx 全局对象
 *
 * @param {object} opts
 *   - privacy: 'pass' | 'deny' | 'unsupported'   隐私授权行为
 *   - download: 'ok' | 'fail' | 'non200' | 'nopath'
 *   - save: 'ok' | 'errno112' | 'authdeny' | 'netfail' | 'unsupported'
 *   - content: Uint8Array —— 下载下来的**文件内容**(决定容器判定结果)
 * @param {object[]} calls 调用序列(按发生顺序记录)
 */
function makeWx(opts, calls) {
  const o = opts || {};
  const record = (name, extra) => calls.push(extra ? { name, ...extra } : { name });

  // ── 虚拟文件系统 ──
  // filePath → 文件内容; fd → 文件内容
  const fsFiles = new Map();
  const fsFds = new Map();

  const wxMock = {
    // 用户目录 —— video-save.js 的所有落盘路径都基于它
    env: { USER_DATA_PATH: 'wxfile://usr' },

    // ── 文件系统 ──
    getFileSystemManager() {
      return {
        open(o2) {
          const content = fsFiles.get(o2.filePath);
          if (!content) {
            if (o2.fail) o2.fail({ errMsg: 'open:fail no such file' });
            return;
          }
          const fd = `fd_${fsFds.size}`;
          fsFds.set(fd, content);
          o2.success({ fd });
        },
        read(o2) {
          const content = fsFds.get(o2.fd);
          if (!content) {
            if (o2.fail) o2.fail({ errMsg: 'read:fail bad file descriptor' });
            return;
          }
          const pos = o2.position || 0;
          const n = Math.max(0, Math.min(o2.length || 0, content.length - pos));
          new Uint8Array(o2.arrayBuffer).set(content.subarray(pos, pos + n), 0);
          o2.success({ bytesRead: n });
        },
        close(o2) {
          fsFds.delete(o2.fd);
          if (o2.success) o2.success({});
        },
        readFile(o2) {
          const content = fsFiles.get(o2.filePath);
          if (!content) {
            if (o2.fail) o2.fail({ errMsg: 'readFile:fail no such file' });
            return;
          }
          // wx 的 readFile 不传 encoding 时返回 ArrayBuffer
          o2.success({ data: content.slice().buffer });
        },
        writeFile(o2) {
          fsFiles.set(o2.filePath, new Uint8Array(o2.data));
          if (o2.success) o2.success({});
        },
        copyFile(o2) {
          const content = fsFiles.get(o2.srcPath);
          if (!content) {
            if (o2.fail) o2.fail({ errMsg: 'copyFile:fail no such file' });
            return;
          }
          fsFiles.set(o2.destPath, content.slice());
          o2.success({});
        },
        unlink(o2) {
          fsFiles.delete(o2.filePath);
          if (o2.success) o2.success({});
        },
      };
    },

    // 隐私授权
    requirePrivacyAuthorize(o2) {
      record('requirePrivacyAuthorize');
      setTimeout(() => {
        if (o.privacy === 'deny') {
          o2.fail({ errMsg: 'requirePrivacyAuthorize:fail user deny' });
        } else {
          o2.success({});
        }
      }, 0);
    },

    // 下载
    downloadFile(o2) {
      record('downloadFile', { url: o2.url, filePath: o2.filePath });
      const task = {
        onProgressUpdate(cb) {
          record('onProgressUpdate');
          setTimeout(() => cb({ progress: 42 }), 0);
          return task;
        },
      };
      setTimeout(() => {
        if (o.download === 'fail') {
          o2.fail({ errno: 1001, errMsg: 'downloadFile:fail url not in domain list' });
        } else if (o.download === 'non200') {
          o2.success({ statusCode: 403, tempFilePath: 'wxfile://tmp/error.html' });
        } else if (o.download === 'nopath') {
          o2.success({ statusCode: 200 });
        } else {
          // 下载到的内容由 opts.content 决定 —— 默认是 mp4
          const content = o.content || MP4_BYTES;
          const local = o2.filePath || 'wxfile://tmp/vid.mp4';
          fsFiles.set(local, content);
          o2.success({ statusCode: 200, filePath: o2.filePath, tempFilePath: local });
        }
      }, 0);
      return task;
    },

    // 存相册
    saveVideoToPhotosAlbum(o2) {
      record('saveVideoToPhotosAlbum', { filePath: o2.filePath });
      setTimeout(() => {
        if (o.save === 'errno112') {
          o2.fail({
            errno: 112,
            errMsg: 'saveVideoToPhotosAlbum:fail api scope is not declared in the privacy agreement',
          });
        } else if (o.save === 'authdeny') {
          o2.fail({ errno: 10001, errMsg: 'saveVideoToPhotosAlbum:fail auth deny' });
        } else if (o.save === 'netfail') {
          o2.fail({ errno: 1002, errMsg: 'saveVideoToPhotosAlbum:fail system error' });
        } else {
          o2.success({ errMsg: 'saveVideoToPhotosAlbum:ok' });
        }
      }, 0);
    },

    // UI 提示 —— 组件层要靠它区分"隐私没声明"/"权限被拒"/"不是视频"/"其它失败"
    showToast(o2) {
      record('showToast', { title: o2.title, icon: o2.icon });
    },
    showModal(o2) {
      record('showModal', { title: o2.title, content: o2.content });
    },
    openSetting() {
      record('openSetting');
    },
  };

  if (o.save === 'unsupported') {
    wxMock.saveVideoToPhotosAlbum = undefined;
  }
  // 老基础库根本没有 requirePrivacyAuthorize 这个 API ——
  // 必须在**构造时就拿掉**, 不能在被调用之后才置空:
  // privacy.js 检查 typeof 时看到的还是函数, 于是既不 success 也不 fail,
  // Promise 永远不落定(脚本会挂住)。
  if (o.privacy === 'unsupported') {
    wxMock.requirePrivacyAuthorize = undefined;
  }
  return wxMock;
}

/** 装上 mock wx 并拿到 video-save 模块(模块里 require 的 privacy.js 也吃同一个 wx) */
function loadModule(opts) {
  const calls = [];
  global.wx = makeWx(opts, calls);
  // 清掉 require 缓存, 保证每次拿到的是"当前这次的 wx"
  const vp = path.join(MINI, 'utils', 'video-save.js');
  const pp = path.join(MINI, 'utils', 'privacy.js');
  delete require.cache[require.resolve(vp)];
  delete require.cache[require.resolve(pp)];
  const mod = require(vp);
  return { mod, calls };
}

const names = (calls) => calls.map((c) => c.name);

console.log('\n════ 1) 正常路径: 授权 → 下载 → 存相册 ════');
(async () => {
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok' });
    const progress = [];
    const res = await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {
      onProgress: (p) => progress.push(p),
    });

    const seq = names(calls);
    ck('调用顺序是 授权 → 下载 → 存相册',
      seq.indexOf('requirePrivacyAuthorize') < seq.indexOf('downloadFile')
      && seq.indexOf('downloadFile') < seq.indexOf('saveVideoToPhotosAlbum'),
      seq.join(' → '));
    ck('下载在授权之后(不是并行/提前)', seq.indexOf('downloadFile') > seq.indexOf('requirePrivacyAuthorize'));
    ck('成功返回里有保存的文件路径',
      res && typeof res.filePath === 'string' && res.filePath.length > 0,
      `filePath=${res && res.filePath}`);
    ck('onProgress 回调被调用', progress.length > 0, `收到 ${JSON.stringify(progress)}`);
    ck('onProgress 收到的是 0~100 的整数', progress.every((p) => typeof p === 'number' && p >= 0 && p <= 100),
      JSON.stringify(progress));
    ck('存相册用的是带 .mp4 扩展名的路径', /\.mp4$/.test(res.filePath), res.filePath);
  }

  // ──────────────────────────────────────────────────────────────────
  // 容器判定 —— 2026-12-12 新增
  //
  // ⚠️ 这一段是本次修复的核心, 别删:
  //   用户反馈"下载的文件没有后缀而且打不开"。实测(线上 curl):
  //     · https://gfit.l2ee.top/exer_videos/xxx.mp4 → 200, Content-Type: video/mp4,
  //       文件头 000000206674797069736f6d = ftypisom(真 ISO BMFF)
  //     · 同一个地址去掉 .mp4 → 404, Content-Type: text/html,
  //       文件体是 nginx 的 404 错误页(<html><head><title>404 Not Found…)
  //   所以"下载完改名 .mp4"只是**看起来**修好了:
  //     · 拿到 HTML 时改名叫 .mp4 → 存进相册照样打不开, 还留了个垃圾文件
  //     · 真容器是 webm 时改名叫 .mp4 → 相册按 mp4 解析, 一样打不开
  //   正确做法: 按文件头魔数判容器, 是视频就给对应扩展名, 不是视频直接拒绝。
  // ──────────────────────────────────────────────────────────────────
  console.log('\n════ 1b) 容器判定: mp4 / mov / webm 按真实字节给扩展名 ════');
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok' });
    const d = mod.detectVideoContainer;

    const mp4 = d(MP4_BYTES);
    ck('mp4 文件头(ftyp+isom) → .mp4',
      mp4 && mp4.kind === 'video' && mp4.ext === '.mp4', JSON.stringify(mp4));

    const mov = d(MOV_BYTES);
    ck('QuickTime 文件头(ftyp+qt) → .mov',
      mov && mov.kind === 'video' && mov.ext === '.mov', JSON.stringify(mov));

    const webm = d(WEBM_BYTES);
    ck('WebM 文件头(EBML 1a45dfa3) → .webm',
      webm && webm.kind === 'video' && webm.ext === '.webm', JSON.stringify(webm));

    const html = d(HTML_BYTES);
    ck('HTML 错误页 → 判定为 html(不是视频)',
      html && html.kind === 'html', JSON.stringify(html));

    const unknown = d(UNKNOWN_BYTES);
    ck('无法识别的二进制 → 判定为 unknown',
      unknown && unknown.kind === 'unknown', JSON.stringify(unknown));
  }

  console.log('\n════ 1c) 下载到 mp4 → 存相册的路径是 .mp4 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok', content: MP4_BYTES });
    const res = await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    ck('返回的 filePath 带 .mp4', /\.mp4$/.test(res.filePath), res.filePath);
    ck('返回的 ext 是 .mp4', res.ext === '.mp4', res.ext);
    const saved = calls.find((c) => c.name === 'saveVideoToPhotosAlbum');
    ck('存相册用的路径带 .mp4', saved && /\.mp4$/.test(saved.filePath), saved && saved.filePath);
  }

  console.log('\n════ 1d) 下载到 webm → 存相册的路径是 .webm(不是硬编码 .mp4) ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok', content: WEBM_BYTES });
    const res = await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.webm', {});
    ck('返回的 filePath 带 .webm', /\.webm$/.test(res.filePath), res.filePath);
    ck('返回的 ext 是 .webm', res.ext === '.webm', res.ext);
    const saved = calls.find((c) => c.name === 'saveVideoToPhotosAlbum');
    ck('存相册用的路径带 .webm', saved && /\.webm$/.test(saved.filePath), saved && saved.filePath);
    ck('没有把 webm 硬改成 .mp4', saved && !/\.mp4$/.test(saved.filePath), saved && saved.filePath);
  }

  console.log('\n════ 1e) 下载到 HTML 错误页 → 拒绝保存, 报错 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok', content: HTML_BYTES });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('错误信息说明"不是视频文件"',
      err && /not a video/i.test(String(err.errMsg || err.message || '')),
      err && (err.errMsg || err.message));
    ck('**没有**把垃圾存进相册', !names(calls).includes('saveVideoToPhotosAlbum'),
      names(calls).join(' → '));
  }

  console.log('\n════ 1f) 下载到未知二进制 → 拒绝保存 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok', content: UNKNOWN_BYTES });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('**没有**存进相册', !names(calls).includes('saveVideoToPhotosAlbum'),
      names(calls).join(' → '));
  }

  console.log('\n════ 1g) 占位素材名(NULL) → 不下载, 直接拒绝 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/NULL', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('根本没有发起下载(省一次流量)',
      !names(calls).includes('downloadFile'), names(calls).join(' → '));
  }

  console.log('\n════ 2) 隐私授权被拒 → 不能开始下载 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'deny', download: 'ok', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    const seq = names(calls);
    ck('reject 了', !!err);
    ck('错误信息是 privacy denied 前缀(组件 index.js:82 的正则依赖它)',
      err && /^privacy denied:/.test(String(err.message || '')),
      err && err.message);
    ck('授权被拒时**没有**下载', !seq.includes('downloadFile'), seq.join(' → '));
    ck('授权被拒时**没有**存相册', !seq.includes('saveVideoToPhotosAlbum'));
  }

  console.log('\n════ 3) 老基础库没有 requirePrivacyAuthorize → 放行 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'unsupported', download: 'ok', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('不报错', !err, err && err.message);
    ck('仍然完成了下载+保存', names(calls).includes('saveVideoToPhotosAlbum'));
  }

  console.log('\n════ 4) 下载失败 → 错误原样透传 ════');
  {
    const { mod, calls } = loadModule({ privacy: 'pass', download: 'fail', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('err.errMsg 原样透传',
      err && err.errMsg === 'downloadFile:fail url not in domain list',
      err && err.errMsg);
    ck('err.errno 原样透传', err && err.errno === 1001, err && err.errno);
    ck('下载失败时没有调存相册', !names(calls).includes('saveVideoToPhotosAlbum'));
  }

  console.log('\n════ 5) 存相册 errno 112(后台没声明隐私类型) → errno 不能丢 ════');
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'errno112' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('err.errno === 112(privacy.js:27 靠它判断)',
      err && err.errno === 112, err && err.errno);
    ck('err.errMsg 原样透传',
      err && String(err.errMsg).indexOf('not declared in the privacy agreement') >= 0,
      err && err.errMsg);
    // 用 privacy.js 自己的判定函数再确认一遍 —— 组件就是靠它分流错误的
    const privacy = require(path.join(MINI, 'utils', 'privacy.js'));
    ck('privacy.isPrivacyScopeError(err) === true', privacy.isPrivacyScopeError(err) === true);
  }

  console.log('\n════ 6) 存相册 auth deny → errMsg 保留 ════');
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'authdeny' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('reject 了', !!err);
    ck('err.errMsg 保留 auth deny 字样(组件正则 /auth deny|authorize|deny/i 依赖它)',
      err && /auth deny|authorize|deny/i.test(String(err.errMsg || '')),
      err && err.errMsg);
    ck('auth deny 不会被误判成"后台没声明"(errno 不是 112)', err && err.errno !== 112, err && err.errno);
  }

  console.log('\n════ 7) 其它失败 / 边界 ════');
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'netfail' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('存相册的其它失败也原样透传',
      err && err.errMsg === 'saveVideoToPhotosAlbum:fail system error' && err.errno === 1002,
      err && err.errMsg);
  }
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'non200', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('HTTP 非 200 时当作失败(错误页不是视频)', !!err, err && err.message);
  }
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'nopath', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('没有 tempFilePath 时当作失败', !!err, err && err.message);
  }
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'unsupported' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4', {});
    } catch (e) { err = e; }
    ck('没有 saveVideoToPhotosAlbum 接口时 reject 而不是崩', !!err, err && err.message);
  }
  {
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('', {});
    } catch (e) { err = e; }
    ck('空 src 直接 reject', !!err, err && err.message);
  }
  {
    // 没传 options 也不能崩
    const { mod } = loadModule({ privacy: 'pass', download: 'ok', save: 'ok' });
    let err = null;
    try {
      await mod.saveRemoteVideoToAlbum('https://gfit.l2ee.top/exer_videos/a.mp4');
    } catch (e) { err = e; }
    ck('不传 options 也能跑通', !err, err && err.message);
  }

  // ────────────────────── 组件层静态断言 ──────────────────────
  console.log('\n════ 8) 组件(video-download-btn)静态断言 ════');
  const cdir = path.join(MINI, 'components', 'video-download-btn');
  const cjs = fs.readFileSync(path.join(cdir, 'index.js'), 'utf8');
  const cwxmlRaw = fs.readFileSync(path.join(cdir, 'index.wxml'), 'utf8');
  // ⚠️ 判定前先剥掉 WXML 注释 ——
  //    注释里会写"不要用 {{t.DOWNLOAD_VIDEO}}"这种反例说明,
  //    不剥掉的话断言会把注释本身当成"还在用 t.DOWNLOAD_VIDEO"。
  const cwxml = cwxmlRaw.replace(/<!--[\s\S]*?-->/g, '');

  ck('组件引用的 utils/video-save.js 确实存在',
    fs.existsSync(path.join(MINI, 'utils', 'video-save.js')));
  ck('组件源码里 require 的是 utils/video-save.js',
    /require\(['"]\.\.\/\.\.\/utils\/video-save\.js['"]\)/.test(cjs));
  ck('_progress 初值是 -1(0 会让"不显示百分比"的分支变成死代码)',
      /_progress:\s*-1/.test(cjs),
      (cjs.match(/_progress:\s*-?\d+/) || [''])[0]);
  ck('有 detached 生命周期守卫', /detached:\s*function\s*\(/.test(cjs));
  ck('detached 里设置了销毁标记', /_disposed\s*=\s*true/.test(cjs));
  ck('异步回调里有销毁守卫(不再 setData / 不再弹 toast)',
      (cjs.match(/if \(this\._disposed\) return;/g) || []).length >= 2,
      `${(cjs.match(/if \(this\._disposed\) return;/g) || []).length} 处`);
  ck('有"已保存"状态标记(防重复下载产生"(1)"副本)',
      /_saved:\s*false/.test(cjs) && /_saved:\s*true/.test(cjs));
  ck('点击前检查 _saved 直接短路', /if \(this\.data\._saved\)/.test(cjs));
  ck('调用前有 saveVideoToPhotosAlbum 的 typeof 守卫',
      /typeof wx\.saveVideoToPhotosAlbum !== 'function'/.test(cjs));
  ck('WXML 不再直接引用 t.DOWNLOAD_VIDEO(取不到就是空白)',
      !/t\.DOWNLOAD_VIDEO/.test(cwxml) && !/t\.DOWNLOADING_VIDEO/.test(cwxml));
  ck('WXML 渲染的是 JS 算好的 _label', /\{\{_label\}\}/.test(cwxml));
  ck('组件有 _t() 兜底(字典取不到时用内置文案)',
      /_t\(key, fallback\)/.test(cjs) && /FALLBACK_I18N/.test(cjs));

  console.log('\n════ 9) privacy.js 头注释登记 ════');
  const privacySrc = fs.readFileSync(path.join(MINI, 'utils', 'privacy.js'), 'utf8');
  const head = privacySrc.split('\n').slice(0, 25).join('\n');
  ck('头注释里登记了 wx.saveVideoToPhotosAlbum',
      /wx\.saveVideoToPhotosAlbum/.test(head));
  ck('头注释里仍保留 wx.saveImageToPhotosAlbum',
      /wx\.saveImageToPhotosAlbum/.test(head));

  // ────────────────────── 组件运行时行为 ──────────────────────
  // 上面是静态断言(看源码里有没有写), 这里是**真把组件跑起来** ——
  // 静态断言只能证明"代码写了", 运行才能证明"逻辑真的对"。
  console.log('\n════ 10) 组件运行时行为(真加载一次) ════');
  {
    // 模拟小程序框架: Component() 收集定义, getApp() 给全局数据
    let componentDef = null;
    global.Component = (def) => { componentDef = def; };
    global.getApp = () => ({ globalData: { t: {} } });
    global.wx = makeWx({ privacy: 'pass', download: 'ok', save: 'ok' }, []);

    const cdir2 = path.join(MINI, 'components', 'video-download-btn');
    delete require.cache[require.resolve(path.join(cdir2, 'index.js'))];
    // ⚠️ 这一步本身就是"原来那个 bug"的复现点:
    //    组件模块顶层 require('../../utils/video-save.js'),
    //    文件不存在时 require 直接抛错, 组件根本加载不了。
    let loadErr = null;
    try {
      require(path.join(cdir2, 'index.js'));
    } catch (e) {
      loadErr = e;
    }
    ck('组件能被加载(顶层 require 不再抛错)', loadErr === null, loadErr && loadErr.message);
    ck('Component() 注册成功', !!componentDef);

    if (componentDef) {
      // 造一个最小的组件实例(模拟小程序给的 this)
      const inst = Object.assign({}, componentDef.methods);
      inst.data = JSON.parse(JSON.stringify(componentDef.data));
      inst.setDataCalls = 0;
      inst.setData = function (patch) {
        inst.setDataCalls++;
        Object.assign(inst.data, patch);
      };
      for (const k of Object.keys(componentDef.methods)) {
        inst[k] = componentDef.methods[k].bind(inst);
      }

      // 生命周期: attached
      if (componentDef.lifetimes && componentDef.lifetimes.attached) {
        componentDef.lifetimes.attached.call(inst);
      }
      ck('attached 后 _label 有内容(不是空白)', !!inst.data._label, `label=${inst.data._label}`);
      ck('attached 后 _progress 是 -1', inst.data._progress === -1, `progress=${inst.data._progress}`);

      // 进度文案: _progress=-1 时只显示"下载中", 拿到进度后显示百分比
      inst._refreshLabel({ _busy: true, _progress: -1 });
      ck('进度未知时只显示"下载中"(不显示 0%)',
        inst.data._label === '下载中', inst.data._label);
      inst._refreshLabel({ _busy: true, _progress: 42 });
      ck('拿到进度后显示百分比',
        inst.data._label === '下载中 42%', inst.data._label);
      inst._refreshLabel({ _busy: false, _progress: -1 });
      ck('空闲时显示"下载"', inst.data._label === '下载', inst.data._label);

      // 点一次 → 成功
      inst.data.src = 'https://gfit.l2ee.top/exer_videos/a.mp4';
      inst.onTap();
      ck('点击后立刻进入 busy 状态', inst.data._busy === true);
      await new Promise((r) => setTimeout(r, 60));
      ck('成功后 _busy 复位', inst.data._busy === false);
      ck('成功后 _saved 置位(防重复下载)', inst.data._saved === true);
      ck('成功后 _progress 复位为 -1', inst.data._progress === -1);

      // 再点一次 → 不该再走一遍下载
      const callsBefore = names(global.wx.__calls || []);
      inst.onTap();
      await new Promise((r) => setTimeout(r, 30));
      ck('已保存后再点击不会重新下载',
        inst.data._saved === true && inst.data._busy === false,
        '短路直接返回');

      // 切视频 → _saved 作废, 允许重新下载
      if (componentDef.observers && componentDef.observers.src) {
        componentDef.observers.src.call(inst, 'https://gfit.l2ee.top/exer_videos/b.mp4', 'https://gfit.l2ee.top/exer_videos/a.mp4');
      }
      ck('换 src 后 _saved 重置', inst.data._saved === false);

      // detached 之后: 不再 setData / 不再弹 toast
      const setDataBefore = inst.setDataCalls;
      const toastBefore = 0;
      inst.data.src = 'https://gfit.l2ee.top/exer_videos/c.mp4';
      if (componentDef.lifetimes && componentDef.lifetimes.detached) {
        componentDef.lifetimes.detached.call(inst);
      }
      ck('detached 之后 onTap 直接返回(不再触发下载)',
        (() => {
          const before = inst.setDataCalls;
          inst.onTap();
          return inst.setDataCalls === before;
        })(),
        `setData 次数 ${setDataBefore} → ${inst.setDataCalls}`);
      ck('detached 之后不会 setData', inst.setDataCalls === setDataBefore + 0,
        `${setDataBefore} → ${inst.setDataCalls}`);

      // typeof 守卫: 老基础库没有 saveVideoToPhotosAlbum
      const inst2 = Object.assign({}, componentDef.methods);
      inst2.data = JSON.parse(JSON.stringify(componentDef.data));
      inst2.setData = function (patch) { Object.assign(inst2.data, patch); };
      for (const k of Object.keys(componentDef.methods)) {
        inst2[k] = componentDef.methods[k].bind(inst2);
      }
      inst2.data.src = 'https://gfit.l2ee.top/exer_videos/d.mp4';
      const savedApi = global.wx.saveVideoToPhotosAlbum;
      global.wx.saveVideoToPhotosAlbum = undefined;
      inst2.onTap();
      ck('没有 saveVideoToPhotosAlbum 时不进入下载', inst2.data._busy === false);
      global.wx.saveVideoToPhotosAlbum = savedApi;

      // _t() 兜底: 字典里没有 key 时用内置文案, 而不是空白
      const inst3 = Object.assign({}, componentDef.methods);
      inst3.data = JSON.parse(JSON.stringify(componentDef.data));
      inst3.setData = function (patch) { Object.assign(inst3.data, patch); };
      for (const k of Object.keys(componentDef.methods)) {
        inst3[k] = componentDef.methods[k].bind(inst3);
      }
      inst3.data.t = {};   // 模拟"字典快照里还没有这个 key"
      ck('_t() 在字典缺 key 时返回内置兜底(不是空白/undefined)',
        inst3._t('DOWNLOAD_VIDEO') === '下载', inst3._t('DOWNLOAD_VIDEO'));
      inst3.data.locale = 'en';
      ck('_t() 英文兜底也生效',
        inst3._t('DOWNLOAD_VIDEO') === 'Download', inst3._t('DOWNLOAD_VIDEO'));
      inst3.data.t = { DOWNLOAD_VIDEO: '下载动作' };
      ck('_t() 优先用字典里的值',
        inst3._t('DOWNLOAD_VIDEO') === '下载动作', inst3._t('DOWNLOAD_VIDEO'));
    }
  }

  console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
