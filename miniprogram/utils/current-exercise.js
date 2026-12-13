// utils/current-exercise.js — 「当前在练的动作」判定(纯函数)
//
// 为什么单独抽出来:
//   1) 这段判定有分支(用户显式指向的动作 / 刚加入还没记组的动作 / 时间戳兜底),
//      混在 Page 里不好测;
//   2) 页面(miniprogram/pages/index/index.js)与自检(tools/check-recommend.js)
//      **共用同一份逻辑** → 自检里跑的就是线上真正在跑的那段判定。
//
// ────────────────────────────────────────────────────────────────────────────
// 【判定顺序】(自上而下, 先命中先返回)
// ────────────────────────────────────────────────────────────────────────────
//   ① 用户当前正在练 / 刚加入的那个动作(页面用 hint 传进来)
//      页面在两个时机更新 hint(都来自已有的事件, 不新增事件):
//        · add-exercise-modal 抛 exerciseadded(带 addedExerciseId)
//          → 用户刚加入了这个动作 → 它就是当前在练的动作;
//        · edit-exercise-modal 抛 saved(带 addedExerciseId)
//          → 用户刚给这个动作记了一组 → 它也是当前在练的动作。
//      a. 它**还没有任何 set 记录**(latestTime=0)→ 就是它。
//         ⚠️ 这里不能只看 latestTime: 刚加入、还没记组的动作 latestTime=0,
//            旧动作的 latestTime 更大 → 只看时间戳会把刚加的动作挤掉,
//            背景视频继续放旧动作的演示(用户 2026-12-13 反馈)。
//      b. 它**已经有 set 记录** → 仍以它为准;
//         只有别的动作 latestTime 更大(用户去练了别的动作)才让位。
//   ② 页面标记的「刚加入、还没记组」那一组
//      (列表第一个 + isLatestAdded + 一条 set 都没有)→ 就是它。
//      这是 hint 丢失时(比如刷新页面)的兜底: 排序把刚加入的动作放在最前。
//   ③ 兜底: latestTime 最大的一组
//      与页面 _updateRestTimer(latestSetTime) / isLatestAdded 高亮**同一口径**
//      (休息计时跟着"最近在练的那一组"走, 背景视频必须一致)。
//
// ⚠️ baseline 的作用: 记下"设 hint 那一刻, 其它动作的 latestTime 水位"。
//    之后若别的动作 latestTime 超过这条水位 → 说明用户是在加入之后才去练了
//    别的动作 → 刚加入的那个动作就让位(否则会一直卡在它身上)。
//
// 依赖方向: 本文件不依赖任何其它模块(纯函数, node 可直接 require)。

/** 取某个动作组的 latestTime(毫秒时间戳; 没有 set 记录 → 0) */
function latestTimeOf(group) {
  return Number(group && group.latestTime) || 0;
}

/** 取某个动作组已记录的 set 条数(没记过 → 0) */
function setCountOf(group) {
  return Array.isArray(group && group.sets) ? group.sets.length : 0;
}

/**
 * latestTime 最大的一组(并列时取靠前的那组)
 * @param {Array} groups
 * @returns {object|null}
 */
function maxLatestTimeGroup(groups) {
  const list = Array.isArray(groups) ? groups : [];
  let best = null;
  list.forEach((g) => {
    if (!best || latestTimeOf(g) > latestTimeOf(best)) best = g;
  });
  return best;
}

/**
 * 判定「当前在练的动作」
 *
 * @param {Array} groups  动作组数组(每组至少有 exercise_id / latestTime / sets)
 * @param {number|null} [hintId]  用户当前正在练/刚加入的动作 id(事件跟踪来的)
 * @param {number} [baseline]      设 hint 那一刻其它动作的 latestTime 水位
 * @returns {object|null} 当前动作组
 */
function pickCurrentExercise(groups, hintId, baseline) {
  const list = Array.isArray(groups) ? groups : [];
  if (!list.length) return null;

  // ③ 兜底: latestTime 最大的一组(页面既有口径)
  const fallback = maxLatestTimeGroup(list) || list[0];

  // ① 用户当前正在练 / 刚加入的那个动作
  const id = Number(hintId);
  if (id) {
    const hint = list.find((g) => Number(g && g.exercise_id) === id);
    if (hint) {
      if (setCountOf(hint) === 0) {
        // ①a 刚加入、还没记任何一组 → 用户心里当前在练的就是它。
        //    但如果加入之后别的动作又记了新组(latestTime 超过水位)
        //    → 用户已经转去练别的 → 让位给那一组。
        const after = maxLatestTimeGroup(list.filter((g) => g !== hint));
        const base = Number(baseline) || 0;
        if (after && latestTimeOf(after) > base) return after;
        return hint;
      }
      // ①b 已经有自己的组 → 仍以它为准, 直到别的动作 latestTime 更大
      if (fallback && fallback !== hint && latestTimeOf(fallback) > latestTimeOf(hint)) {
        return fallback;
      }
      return hint;
    }
    // hint 的动作已经不在这次训练里(被删了) → 走兜底
  }

  // ② 「刚加入、还没记组」的那一组(列表第一个 + isLatestAdded + 没有 set)
  const first = list[0];
  if (first && first.isLatestAdded && setCountOf(first) === 0) return first;

  return fallback;
}

module.exports = {
  latestTimeOf,
  setCountOf,
  maxLatestTimeGroup,
  pickCurrentExercise,
};
