// utils/video-save.js — 把网络视频下载到本地相册
//
// 为什么要单独抽一个模块:
//   组件(components/video-download-btn)只管 UI(按钮/进度/错误提示),
//   "授权 → 下载 → 存相册"这条流程放这里, 以后别的地方要存演示视频直接复用。
//
// ⚠️ 顺序很重要: **先隐私授权, 再下载**。
//   视频比海报大得多(几十 MB), 先下载完再弹隐私窗 —— 用户干等几十秒才被拦, 体验极差。
//   跟 components/workout-summary-modal/index.js:221 的海报流程保持一致。
//
// 错误约定: **原样透传**。
//   wx 的 err 对象带 errno / errMsg, utils/privacy.js 靠 err.errno === 112
//   判断"后台没声明隐私类型", 组件靠 err.errMsg 的正则分流五类错误。
//   所以这里既不包成普通 Error, 也不改写 errMsg。
//   唯一的例外是隐私授权被拒 —— utils/privacy.js:54 已经包成
//   new Error('privacy denied: ...'), 组件 index.js:82 的正则依赖这个前缀。
//
// ── 为什么不能"下载完改个后缀 .mp4"就完事 ──
//   2026-12-12 实测线上 https://gfit.l2ee.top/exer_videos/*.mp4:
//     · 带 .mp4 的地址 → 200, Content-Type: video/mp4, 文件头 `ftypisom`(真 ISO BMFF)
//     · 同一个地址去掉 .mp4 → 404, 返回的是 **nginx 的 HTML 错误页**(153 字节)
//   也就是说"服务端到底返回了什么"决定了能不能播, 光改后缀救不了:
//     · 拿到 HTML 错误页 → 改叫 .mp4 一样打不开, 而且往相册里塞了一份垃圾
//     · 真容器是 webm → 硬改 .mp4, 相册按 mp4 解析 → 同样打不开
//   所以本模块改成:
//     **按文件头字节判定真实容器 → 按容器给扩展名 → 非视频直接拒绝入库**。

const privacy = require('./privacy.js');

// 相册能识别的视频扩展名 —— 判定结果只允许落在这些里面
const VIDEO_EXTS = ['.mp4', '.mov', '.m4v', '.3gp', '.3g2', '.avi', '.webm', '.mkv', '.ogv'];

// 读文件头这么多字节 —— 所有容器魔数都在前 16 字节内
const HEAD_BYTES = 32;

/**
 * 按文件头字节判定真实容器
 *
 * 返回:
 *   { kind: 'video', ext, mime }  —— 认得出是什么视频
 *   { kind: 'html' }              —— 是 HTML(多半是服务端的 404 页 / 登录页)
 *   { kind: 'unknown' }           —— 认不出来的二进制
 *
 * ⚠️ 为什么不用文件扩展名判定:
 *   扩展名是**别人给的**(URL 末段 / 上传时的原始文件名), 文件头才是文件自己的身份。
 *   nginx 按扩展名发 Content-Type, 但内容是不是对应这个扩展名, 只有魔数说了算。
 *
 * @param {Uint8Array} head 文件前若干字节
 * @returns {{kind: string, ext?: string, mime?: string}}
 */
function detectVideoContainer(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head || 0);
  const ascii = (off, len) => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(b[off + i] || 0);
    return s;
  };

  // ── HTML 错误页 / 登录页 ──
  // 服务端 404 时 nginx 会返回一小段 HTML(<html><head><title>404 Not Found…),
  // 不拦的话这段 HTML 会被当成视频存进相册 —— 用户点开只有一堆标签。
  const lead = ascii(0, 8).toLowerCase();
  if (lead.indexOf('<html') === 0 || lead.indexOf('<!do') === 0 || lead.indexOf('<head') === 0) {
    return { kind: 'html' };
  }

  if (b.length < 12) return { kind: 'unknown' };

  // ── ISO BMFF: mp4 / mov / m4v ──
  // 第 4~8 字节是 'ftyp', 第 8~12 是 major brand
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4);
    if (brand === 'qt  ') return { kind: 'video', ext: '.mov', mime: 'video/quicktime' };
    if (brand === 'M4V ') return { kind: 'video', ext: '.m4v', mime: 'video/x-m4v' };
    // isom / iso2 / mp41 / mp42 / avc1 … 都按 mp4 处理
    return { kind: 'video', ext: '.mp4', mime: 'video/mp4' };
  }

  // ── AVI: 'RIFF' … 'AVI ' ──
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'AVI ') {
    return { kind: 'video', ext: '.avi', mime: 'video/x-msvideo' };
  }

  // ── Matroska / WebM: EBML 头 1A 45 DF A3 ──
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return { kind: 'video', ext: '.webm', mime: 'video/webm' };
  }

  // ── Ogg ──
  if (ascii(0, 4) === 'OggS') {
    return { kind: 'video', ext: '.ogv', mime: 'video/ogg' };
  }

  return { kind: 'unknown' };
}

/**
 * 读文件的前若干字节
 *
 * ⚠️ 为什么先落到用户目录再读:
 *   wx.downloadFile 不指定 filePath 时, 文件在 http://tmp/ 下,
 *   那里的文件能不能被 FileSystemManager 读到**没有官方保证**。
 *   指定 filePath 直接落到 USER_DATA_PATH, 之后的读/写/复制全都稳。
 *
 * ⚠️ 为什么优先 open+read:
 *   整份 readFile 会把几十 MB 的视频整个读进内存 —— 小程序内存吃紧,
 *   读完只为了看前 32 个字节, 太浪费。open+read 只读需要的字节数。
 *   老基础库没有 read(2.16.1 起才有)时退回 readFile。
 *
 * @param {string} filePath 本地路径
 * @param {number} len 要读多少字节
 * @returns {Promise<Uint8Array>}
 */
function readHeadBytes(filePath, len) {
  return new Promise((resolve, reject) => {
    let fs = null;
    try {
      fs = wx.getFileSystemManager();
    } catch (e) {
      reject(new Error('readHeadBytes:fail fs unavailable'));
      return;
    }
    if (!fs) {
      reject(new Error('readHeadBytes:fail fs unavailable'));
      return;
    }

    // ── 兜底: 整份读 ──
    const fallback = () => {
      if (typeof fs.readFile !== 'function') {
        reject(new Error('readHeadBytes:fail fs.readFile not supported'));
        return;
      }
      fs.readFile({
        filePath,
        success: (res) => {
          const data = res && res.data;
          if (!data) {
            reject(new Error('readHeadBytes:fail empty data'));
            return;
          }
          const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
          resolve(bytes.slice(0, len));
        },
        fail: (err) => reject(err),
      });
    };

    if (typeof fs.open !== 'function' || typeof fs.read !== 'function') {
      fallback();
      return;
    }

    fs.open({
      filePath,
      flag: 'r',
      success: (openRes) => {
        const fd = openRes && openRes.fd;
        const closeFd = () => {
          try {
            if (typeof fs.close === 'function') fs.close({ fd, fail: () => {} });
          } catch (e) {
            // 关闭失败无所谓, 句柄会随小程序销毁回收
          }
        };
        const buf = new ArrayBuffer(len);
        fs.read({
          fd,
          arrayBuffer: buf,
          length: len,
          position: 0,
          success: (readRes) => {
            const n = readRes && typeof readRes.bytesRead === 'number' ? readRes.bytesRead : len;
            closeFd();
            resolve(new Uint8Array(buf).slice(0, n));
          },
          fail: (err) => {
            closeFd();
            reject(err);
          },
        });
      },
      fail: () => fallback(),
    });
  });
}

/**
 * 把源文件复制成"带正确扩展名"的用户文件
 *
 * ⚠️ 为什么不用 fs.saveFile / fs.rename:
 *   · saveFile 是"移动"语义 —— 会把源文件搬走, 失败时源文件状态不确定;
 *     而且它要求目标路径不能已存在, 同一毫秒两次下载就会撞 1301005。
 *   · rename 在部分 iOS 真机上没有写权限(社区实测), 线上翻车不好查。
 *   copyFile(2.16.1+)是最贴切的一条: 只复制、不动源文件、不检查目标是否存在。
 *   老基础库没有 copyFile 时退回 readFile + writeFile。
 *
 * @param {string} srcPath 源路径
 * @param {string} destPath 目标路径(必须带扩展名)
 * @returns {Promise<string>} destPath
 */
function copyToNamedFile(srcPath, destPath) {
  return new Promise((resolve, reject) => {
    let fs = null;
    try {
      fs = wx.getFileSystemManager();
    } catch (e) {
      reject(new Error('copyToNamedFile:fail fs unavailable'));
      return;
    }
    if (!fs) {
      reject(new Error('copyToNamedFile:fail fs unavailable'));
      return;
    }

    if (typeof fs.copyFile === 'function') {
      fs.copyFile({
        srcPath,
        destPath,
        success: () => resolve(destPath),
        fail: (err) => {
          // copyFile 失败(比如目标已存在)时也别急着放弃 —— 退回读写一份
          copyByReadWrite(fs, srcPath, destPath, resolve, reject);
        },
      });
      return;
    }

    copyByReadWrite(fs, srcPath, destPath, resolve, reject);
  });
}

/**
 * 读一份写一份 —— copyFile 不可用时的兜底
 */
function copyByReadWrite(fs, srcPath, destPath, resolve, reject) {
  if (typeof fs.readFile !== 'function' || typeof fs.writeFile !== 'function') {
    reject(new Error('copyToNamedFile:fail fs api not supported'));
    return;
  }
  fs.readFile({
    filePath: srcPath,
    success: (res) => {
      const data = res && res.data;
      if (!data) {
        reject(new Error('copyToNamedFile:fail empty data'));
        return;
      }
      fs.writeFile({
        filePath: destPath,
        data,
        success: () => resolve(destPath),
        fail: (err) => reject(err),
      });
    },
    fail: (err) => reject(err),
  });
}

/**
 * 删掉本地文件
 *
 * ⚠️ 为什么下载完要删:
 *   小程序用户目录配额有限(单文件 100M, 总量也有上限),
 *   每次下载都留一份的话, 用户多下几次就再也存不进去了。
 *   存进相册之后本地就没用了, 立刻删掉。
 */
function removeLocalFile(filePath) {
  try {
    const fs = wx.getFileSystemManager();
    if (!fs || typeof fs.unlink !== 'function' || !filePath) return;
    fs.unlink({ filePath, fail: () => {} });
  } catch (e) {
    // 删不掉不影响主流程
  }
}

/**
 * 下载网络视频 → 本地文件
 *
 * ⚠️ wx.downloadFile 返回的是 DownloadTask, 进度靠 task.onProgressUpdate 拿。
 *    拿不到 task(老基础库)就静默跳过 —— 没有进度条照样能下载完。
 *
 * ⚠️ 指定 filePath 直接落到用户目录(基础库 1.8.0 起支持):
 *    · 文件名带 .part 后缀 —— 这只是"下载中"的中转名, 判定完容器会再复制成正式名
 *    · 落用户目录才能被 FileSystemManager 稳定读写(见 readHeadBytes 的注释)
 *    · 用随机后缀避免同一毫秒两次下载撞"文件已存在"(1301005)
 *
 * @param {string} src 网络地址
 * @param {function(number)} [onProgress] 百分比回调(0~100)
 * @returns {Promise<string>} 本地文件路径
 */
function downloadVideo(src, onProgress) {
  return new Promise((resolve, reject) => {
    let task = null;
    let target = '';
    try {
      const base = (wx.env && wx.env.USER_DATA_PATH) || '';
      const rand = Math.random().toString(36).slice(2, 8);
      target = base ? `${base}/gfit_dl_${Date.now()}_${rand}.part` : '';

      const opts = {
        url: src,
        // 视频比海报大得多, 默认超时偏短 —— 给 60s
        timeout: 60000,
      };
      if (target) opts.filePath = target;

      task = wx.downloadFile({
        ...opts,
        success: (res) => {
          const status = res && res.statusCode;
          // 业务服务器偶尔会用 3xx/4xx 回答, 那拿到的文件是错误页而不是视频
          if (status && status !== 200) {
            const err = new Error(`downloadVideo:fail status ${status}`);
            err.errMsg = `downloadFile:fail status ${status}`;
            reject(err);
            return;
          }
          // 指定了 filePath 时给 res.filePath; 老基础库忽略该参数时给 res.tempFilePath
          const local = (res && (res.filePath || res.tempFilePath)) || '';
          if (!local) {
            const err = new Error('downloadVideo:fail no local path');
            err.errMsg = 'downloadFile:fail no tempFilePath';
            reject(err);
            return;
          }
          resolve(local);
        },
        // 原样透传 —— errno / errMsg 都不能丢
        fail: (err) => reject(err),
      });
    } catch (e) {
      reject(e);
      return;
    }

    if (task && typeof task.onProgressUpdate === 'function') {
      task.onProgressUpdate((res) => {
        if (typeof onProgress !== 'function') return;
        const p = res && res.progress;
        if (typeof p !== 'number' || isNaN(p)) return;
        onProgress(Math.max(0, Math.min(100, Math.round(p))));
      });
    }
  });
}

/**
 * 临时文件 → 系统相册
 *
 * @param {string} filePath
 * @returns {Promise<object>} wx 的 success 回调参数
 */
function saveToAlbum(filePath) {
  return new Promise((resolve, reject) => {
    // 老基础库没这个接口 —— 早失败好过下载完几十 MB 才发现存不了
    if (typeof wx.saveVideoToPhotosAlbum !== 'function') {
      const err = new Error('saveVideoToPhotosAlbum:fail api not supported');
      err.errMsg = 'saveVideoToPhotosAlbum:fail api not supported';
      reject(err);
      return;
    }
    wx.saveVideoToPhotosAlbum({
      filePath,
      success: (res) => resolve(res || { filePath }),
      // 原样透传 —— errno 112(后台没声明隐私类型)/ auth deny 都要靠它分流
      fail: (err) => reject(err),
    });
  });
}

/**
 * 从 URL 末段取文件名 —— 判断是不是"根本没有素材"的占位名
 *
 * ⚠️ 为什么要在下载前拦:
 *   库里 video_name 有历史遗留的字面量 'NULL'(见本仓库
 *   docs/gfit_admin_null_cleanup_backend_patch.md)。小程序端 wx:if="{{video_name}}"
 *   对字符串 'NULL' 判**真**, 于是会去请求 /exer_videos/NULL ——
 *   实测返回 404 + nginx 的 HTML 错误页。不拦的话, 用户点的"下载"存进相册的是一段 HTML。
 *
 * @param {string} src
 * @returns {string} 文件名(去掉查询串)
 */
function basenameOf(src) {
  const s = String(src || '');
  const noQuery = s.split('?')[0].split('#')[0];
  const parts = noQuery.split('/');
  return parts[parts.length - 1] || '';
}

/**
 * 下载网络视频并保存到相册
 *
 * 流程: 隐私授权 → 下载 → 判定真实容器 → 按容器落成带扩展名的文件 → 存相册 → 清理本地副本
 *
 * @param {string} src 网络视频地址
 * @param {{onProgress?: function(number)}} [options] onProgress 收到 0~100 的百分比
 * @returns {Promise<{src: string, tempFilePath: string, filePath: string, ext: string}>}
 *   成功 resolve 保存到的文件信息; 失败 reject(错误原样透传)
 */
async function saveRemoteVideoToAlbum(src, options) {
  const opts = options || {};
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  if (!src) {
    const err = new Error('saveRemoteVideoToAlbum:fail empty src');
    err.errMsg = 'saveRemoteVideoToAlbum:fail empty src';
    throw err;
  }

  // 0) 占位名早失败 —— 别去下载一个根本不存在的素材
  const name = basenameOf(src);
  if (!name || name.toUpperCase() === 'NULL') {
    const err = new Error('saveRemoteVideoToAlbum:fail placeholder source');
    err.errMsg = 'downloadVideo:fail source is not a video file';
    throw err;
  }

  // 1) 先隐私授权 —— 用户同意之后再开始下载
  await privacy.ensurePrivacyAuthorized();

  // 2) 下载
  const localPath = await downloadVideo(src, onProgress);

  let namedPath = '';
  try {
    // 3) 判定真实容器 —— 只认文件头, 不认扩展名
    const head = await readHeadBytes(localPath, HEAD_BYTES);
    const detected = detectVideoContainer(head);

    if (detected.kind !== 'video' || !detected.ext || VIDEO_EXTS.indexOf(detected.ext) < 0) {
      // HTML 错误页 / 未知容器 —— 明确报错, 别把垃圾存进相册
      const err = new Error('saveRemoteVideoToAlbum:fail content is not a video file');
      err.errMsg = 'downloadVideo:fail content is not a video file';
      throw err;
    }

    // 4) 按真实容器给扩展名 —— mp4 就是 .mp4, webm 就是 .webm
    const base = (wx.env && wx.env.USER_DATA_PATH) || '';
    const rand = Math.random().toString(36).slice(2, 8);
    const destPath = base ? `${base}/gfit_video_${Date.now()}_${rand}${detected.ext}` : '';
    if (!destPath) {
      const err = new Error('saveRemoteVideoToAlbum:fail no user data path');
      err.errMsg = 'saveVideoToPhotosAlbum:fail no user data path';
      throw err;
    }
    namedPath = await copyToNamedFile(localPath, destPath);
  } catch (e) {
    // 下载/判定中途失败 —— 中转文件别留在用户目录里占配额
    removeLocalFile(localPath);
    throw e;
  }

  // 5) 存相册
  try {
    await saveToAlbum(namedPath);
  } catch (e) {
    removeLocalFile(localPath);
    throw e;
  }

  // 6) 收工 —— 相册里已经是副本, 本地的立刻删掉(配额有限)
  removeLocalFile(localPath);
  removeLocalFile(namedPath);

  return {
    src,
    tempFilePath: localPath,
    filePath: namedPath,
    ext: namedPath.slice(namedPath.lastIndexOf('.')),
  };
}

module.exports = {
  saveRemoteVideoToAlbum,
  // ↓↓↓ 下面三个是给 tools/check-video-save.js 自检用的, 业务代码不要直接调
  detectVideoContainer,
  readHeadBytes,
  basenameOf,
};
