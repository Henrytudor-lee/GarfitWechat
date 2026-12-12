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
//   判断"后台没声明隐私类型", 组件靠 err.errMsg 的正则分流四类错误。
//   所以这里既不包成普通 Error, 也不改写 errMsg。
//   唯一的例外是隐私授权被拒 —— utils/privacy.js:54 已经包成
//   new Error('privacy denied: ...'), 组件 index.js:82 的正则依赖这个前缀。

const privacy = require('./privacy.js');

// 相册能识别的视频扩展名 —— 用来判断要不要补 .mp4
const VIDEO_EXTS = ['.mp4', '.mov', '.m4v', '.3gp', '.3g2', '.avi', '.webm', '.mkv'];

/**
 * 给没有扩展名的临时文件补一个 .mp4
 *
 * 为什么: 服务端的视频地址可能不带扩展名, wx.downloadFile 拿到的 tempFilePath
 *   也就没有扩展名 —— 这种文件存进相册会被系统当成"未知类型", 用户点开播放不了。
 *   所以复制一份带 .mp4 的再存。
 *
 * ⚠️ 复制失败(比如超过本地文件大小限制)就退回原路径 ——
 *    存不存得进去另说, 至少别把整个流程搞挂。
 *
 * @param {string} tempFilePath
 * @returns {Promise<string>} 带扩展名(或退回原样)的文件路径
 */
function withVideoExtension(tempFilePath) {
  if (!tempFilePath) return Promise.resolve(tempFilePath);

  const lower = String(tempFilePath).toLowerCase();
  if (VIDEO_EXTS.some((ext) => lower.endsWith(ext))) {
    return Promise.resolve(tempFilePath);
  }

  return new Promise((resolve) => {
    try {
      const base = (wx.env && wx.env.USER_DATA_PATH) || '';
      const fs = wx.getFileSystemManager();
      if (!base || !fs || typeof fs.saveFile !== 'function') {
        resolve(tempFilePath);
        return;
      }
      const target = `${base}/video_${Date.now()}.mp4`;
      fs.saveFile({
        tempFilePath,
        filePath: target,
        success: (res) => resolve((res && res.savedFilePath) || target),
        fail: () => resolve(tempFilePath),
      });
    } catch (e) {
      resolve(tempFilePath);
    }
  });
}

/**
 * 下载网络视频 → 本地临时文件
 *
 * ⚠️ wx.downloadFile 返回的是 DownloadTask, 进度靠 task.onProgressUpdate 拿。
 *    拿不到 task(老基础库)就静默跳过 —— 没有进度条照样能下载完。
 *
 * @param {string} src 网络地址
 * @param {function(number)} [onProgress] 百分比回调(0~100)
 * @returns {Promise<string>} tempFilePath
 */
function downloadVideo(src, onProgress) {
  return new Promise((resolve, reject) => {
    let task = null;
    try {
      task = wx.downloadFile({
        url: src,
        success: (res) => {
          const status = res && res.statusCode;
          // 业务服务器偶尔会用 3xx/4xx 回答, 那拿到的 tempFilePath 是错误页而不是视频
          if (status && status !== 200) {
            const err = new Error(`downloadVideo:fail status ${status}`);
            err.errMsg = `downloadFile:fail status ${status}`;
            reject(err);
            return;
          }
          if (!res || !res.tempFilePath) {
            const err = new Error('downloadVideo:fail no tempFilePath');
            err.errMsg = 'downloadFile:fail no tempFilePath';
            reject(err);
            return;
          }
          resolve(res.tempFilePath);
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
 * 下载网络视频并保存到相册
 *
 * 流程: 隐私授权 → 下载(带进度) → 补扩展名 → 存相册
 *
 * @param {string} src 网络视频地址
 * @param {{onProgress?: function(number)}} [options] onProgress 收到 0~100 的百分比
 * @returns {Promise<{src: string, tempFilePath: string, filePath: string}>}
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

  // 1) 先隐私授权 —— 用户同意之后再开始下载
  await privacy.ensurePrivacyAuthorized();

  // 2) 下载
  const tempFilePath = await downloadVideo(src, onProgress);

  // 3) 无扩展名兜底 —— 相册里要能播
  const filePath = await withVideoExtension(tempFilePath);

  // 4) 存相册
  await saveToAlbum(filePath);

  return { src, tempFilePath, filePath };
}

module.exports = {
  saveRemoteVideoToAlbum,
};
