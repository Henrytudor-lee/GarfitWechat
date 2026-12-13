// utils/pro-shares-mock.js —— 「达人推荐」训练分享的 mock 数据层
//
// ⚠️⚠️ **已停用(2026-12-13)** ⚠️⚠️
//
//   后端 pro.shares / pro.shareDetail 已上线(线上 build 2d4aa5b), 生产库已导入
//   17 条分享 / 86 条动作(全部 approved + 已被运营勾选) → 小程序数据层已切真接口。
//
//   · 本文件**不再被引用**: utils/pro-shares.js 里已经没有 require('./pro-shares-mock.js')
//     (不占主包体积, 也避免真接口 / mock 两套口径混用)
//   · **文件保留**, 方便以后回退或核对数据
//   · 要回退看历史版本: git show d0934b5:miniprogram/utils/pro-shares.js
//
//   这份数据同时也是**下一批导入的数据源**(后端 import-pro-tan-chengyi.ts 的输入),
//   别当成"临时垃圾"删掉。
//
// 数据来源(唯一, 不许自己编动作名):
//   ① 动作条目 / 分享元信息 ← /Volumes/world/program/gfit-backend/docs/pro_tan_chengyi_back_import_20261212.json
//      (谭成义 B站数据集 · 2026-12-12 抓取 · 17 支源视频 / 86 条动作)
//   ② 库内动作字段 ← 生产库 exercises_library 的只读快照(2026-12-12)
//      → tools/pro-library-snapshot-20261212.json
//
// 口径(用户 2026-12-12 拍板):
//   · **一支源视频 = 一次分享** → 17 支视频 = 17 条分享
//   · 分享主题默认取视频标题(运营可改)
//   · 类别面板 = 这一支视频内的动作按功能类别分组, 默认只展开第一个
//   · **置信度(match_level / match_confidence)是内部数据, 不下发前端也不展示**
//     —— 所以本文件里根本没有这两个字段
//   · isRecommended = 后台人工勾选位(源 JSON 无此字段, mock 层显式建模)
//
// 🔁 重新生成这份 mock: node tools/gen-pro-shares-mock.js

module.exports = {
  source: "/Volumes/world/program/gfit-backend/docs/pro_tan_chengyi_back_import_20261212.json",
  shares: [
    {
      "id": 1,
      "curatorId": 1,
      "title": "背部训练先从热身激活开始",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/53945292f060647327150ed718cc5b5400504628.jpg",
      "durationSec": 490,
      "viewCount": 117770,
      "likeCount": 3843,
      "sourceVideoId": "BV19AxrzQEEH",
      "source_video_id": "BV19AxrzQEEH",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV19AxrzQEEH",
      "itemCount": 3,
      "totalItemCount": 3,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2,
          "items": [
            {"id":1001,"itemSeq":1,"title":"跪姿凳上肘屈伸（肩袖热身）","reason":"跪地把肘搭在平板凳上，手腕/手肘/肩保持在一条平面；保持外旋位，两个肘距与肩同宽；身体重心后推，肘伸直后反复做肘屈伸，标准时手会抖。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV19AxrzQEEH","source_video_id":"BV19AxrzQEEH","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/53945292f060647327150ed718cc5b5400504628.jpg","durationSec":490,"sourceTimeText":"00:21","sourceTimeSec":21,"isRecommended":true},
            {"id":1002,"itemSeq":2,"title":"肩胛下肌内旋激活（低位/高位）","reason":"拉到大臂与身体齐平的高度，手腕扣起、大臂微微外展，吸气把气吸到背阔肌后做内旋训练；低位时可把手肘微伸直，右胸腔保持扩张，训练内旋能力以支撑大圆肌/背部展示。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":1667,"name":"Cable Seated Shoulder Internal Rotation","name_zh":"绳索坐姿肩内旋","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02161101-Cable-Seated-Shoulder-Internal-Rotation_Back_small.png","video_name":"02161201-Cable-Seated-Shoulder-Internal-Rotation_Back.mp4","sourceVideoId":"BV19AxrzQEEH","source_video_id":"BV19AxrzQEEH","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/53945292f060647327150ed718cc5b5400504628.jpg","durationSec":490,"sourceTimeText":"02:21","sourceTimeSec":141,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1,
          "items": [
            {"id":1003,"itemSeq":3,"title":"宽距高位下拉","reason":"握到最宽位；腰向后推、胸向前，把肩胛骨卡在往下走不了的位置；吸满气让背部充盈；下拉只到眼睛高度，放回时微屈不落到底，幅度不要过大以免肩部压力增加。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3487,"name":"Cable Bar Lateral Pulldown","name_zh":"宽握高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"22471101-Cable-Bar-Lateral-Pulldown-(female)_Back_small.png","video_name":"22471201-Cable-Bar-Lateral-Pulldown-(female)_Back.mp4","sourceVideoId":"BV19AxrzQEEH","source_video_id":"BV19AxrzQEEH","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/53945292f060647327150ed718cc5b5400504628.jpg","durationSec":490,"sourceTimeText":"05:18","sourceTimeSec":318,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 2,
      "curatorId": 1,
      "title": "背部焚决教学来啦",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/484d7e5a9132affd8e83f3b1e940966b022bdef9.jpg",
      "durationSec": 567,
      "viewCount": 113772,
      "likeCount": 4682,
      "sourceVideoId": "BV1fv4izEExY",
      "source_video_id": "BV1fv4izEExY",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1fv4izEExY",
      "itemCount": 4,
      "totalItemCount": 4,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1,
          "items": [
            {"id":1004,"itemSeq":1,"title":"凳上肘屈伸（三头热身）","reason":"手掌撑在平板凳上，整个人向后推；肩胛骨顶起后做肘屈伸，五指伸直，不要塌腰。背与三头会明显充血，是背部训练的高效热身。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1fv4izEExY","source_video_id":"BV1fv4izEExY","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/484d7e5a9132affd8e83f3b1e940966b022bdef9.jpg","durationSec":567,"sourceTimeText":"01:39","sourceTimeSec":99,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3,
          "items": [
            {"id":1005,"itemSeq":2,"title":"直臂下压（大圆肌模式）","reason":"握距约 1.5 倍肩宽（15/16 号握把），不要用窄杆；正手握、扣腕抬肘；微微俯身下压到大腿，压到底；回程 3~4 秒肩不耸；上 2/3 行程，重点是大圆肌。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1688,"name":"Cable Straight Arm Pulldown","name_zh":"绳索直臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02371101-Cable-Straight-Arm-Pulldown-(with-rope)_Back-FIX_small.png","video_name":"02371201-Cable-Straight-Arm-Pulldown-(with-rope)_Back.mp4","sourceVideoId":"BV1fv4izEExY","source_video_id":"BV1fv4izEExY","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/484d7e5a9132affd8e83f3b1e940966b022bdef9.jpg","durationSec":567,"sourceTimeText":"03:24","sourceTimeSec":204,"isRecommended":true},
            {"id":1006,"itemSeq":3,"title":"直臂下压（中立位宽握模式）","reason":"与前一个模式同握距，但身体保持中立位角度、不俯身甚至完全不俯身；肘锁死只动肩，下压 2/3 必须压到底；忌手肘跟着弯变成三头下压。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1688,"name":"Cable Straight Arm Pulldown","name_zh":"绳索直臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02371101-Cable-Straight-Arm-Pulldown-(with-rope)_Back-FIX_small.png","video_name":"02371201-Cable-Straight-Arm-Pulldown-(with-rope)_Back.mp4","sourceVideoId":"BV1fv4izEExY","source_video_id":"BV1fv4izEExY","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/484d7e5a9132affd8e83f3b1e940966b022bdef9.jpg","durationSec":567,"sourceTimeText":"03:24","sourceTimeSec":204,"isRecommended":true},
            {"id":1007,"itemSeq":4,"title":"宽握高位下拉（桡侧发力）","reason":"握到最宽位下拉，只拉到眼睛高度；收腹、骨盆保持中立避免骨盆前移；手腕向内扣但不折腕，做桡偏发力，用食指+拇指（虎口）而不是小指发力；不要沉肩也不必耸肩，遵循身体感受，练肩胛骨功能与背的收紧。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3487,"name":"Cable Bar Lateral Pulldown","name_zh":"宽握高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"22471101-Cable-Bar-Lateral-Pulldown-(female)_Back_small.png","video_name":"22471201-Cable-Bar-Lateral-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1fv4izEExY","source_video_id":"BV1fv4izEExY","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/484d7e5a9132affd8e83f3b1e940966b022bdef9.jpg","durationSec":567,"sourceTimeText":"06:33","sourceTimeSec":393,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 3,
      "curatorId": 1,
      "title": "继续背部焚决教学训练",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/abae1aaa2f992def4f23e5dc20d1e5f6eee9711c.jpg",
      "durationSec": 471,
      "viewCount": 39061,
      "likeCount": 1371,
      "sourceVideoId": "BV1BTWWzuEMs",
      "source_video_id": "BV1BTWWzuEMs",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1BTWWzuEMs",
      "itemCount": 3,
      "totalItemCount": 3,
      "categories": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3
        }
      ],
      "categoryTags": [
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3,
          "items": [
            {"id":1008,"itemSeq":1,"title":"反手（反握）高位下拉","reason":"反手位对应更多肩屈/肩伸；握距与肩同宽即可（不建议太窄）；可选择半卧；先收紧腹肌再下拉，肩不要弯起来让目标肌肉收得更紧；放回多一点，微微前倾；很多背部受限的根源是背收不紧。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4845,"name":"Reverse Grip Machine Lat Pulldown","name_zh":"反握高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"36151101-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back_small.png","video_name":"36151201-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1BTWWzuEMs","source_video_id":"BV1BTWWzuEMs","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/abae1aaa2f992def4f23e5dc20d1e5f6eee9711c.jpg","durationSec":471,"sourceTimeText":"01:06","sourceTimeSec":66,"isRecommended":true},
            {"id":1009,"itemSeq":2,"title":"坐姿划船（主动肩胛后缩版：菱形肌/三角肌后束）","reason":"正手和对握都可以；收紧腹肌后深吸一口气；肩胛主动后缩而不是被动后缩；胸口抵住靠背不要挺腰起来；幅度不要拉到到底，放少一点；用来建立主动肩胛后缩能力（很多人肩痛就是肩胛后缩能力不够）。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":270,"name":"seated row","name_zh":"坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"08611101-Cable-seated-row_Back_small.png","video_name":"08611201-Cable-Seated-Row_Back-FIX_.mp4","sourceVideoId":"BV1BTWWzuEMs","source_video_id":"BV1BTWWzuEMs","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/abae1aaa2f992def4f23e5dc20d1e5f6eee9711c.jpg","durationSec":471,"sourceTimeText":"03:57","sourceTimeSec":237,"isRecommended":true},
            {"id":1010,"itemSeq":3,"title":"坐姿划船（肩屈肩伸/下背阔外延版）","reason":"绳索划船或固定器械划船都可以；屁股后坐、躯干微前倾；胸口抵住凳子，骨盆稳定；发力状态下拉，抑制肩胛骨后缩、只让肩肘动；回程不要放太多，目标肌肉的离心行程有限，放多了就变成纯放重量。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":270,"name":"seated row","name_zh":"坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"08611101-Cable-seated-row_Back_small.png","video_name":"08611201-Cable-Seated-Row_Back-FIX_.mp4","sourceVideoId":"BV1BTWWzuEMs","source_video_id":"BV1BTWWzuEMs","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/abae1aaa2f992def4f23e5dc20d1e5f6eee9711c.jpg","durationSec":471,"sourceTimeText":"05:30","sourceTimeSec":330,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 4,
      "curatorId": 1,
      "title": "焚决可成长性背部训练模式",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/2ab40d607fa953fa231e05bf8034069d44e70da2.jpg",
      "durationSec": 548,
      "viewCount": 29409,
      "likeCount": 987,
      "sourceVideoId": "BV1GaWXz1ExX",
      "source_video_id": "BV1GaWXz1ExX",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1GaWXz1ExX",
      "itemCount": 3,
      "totalItemCount": 3,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1,
          "items": [
            {"id":1011,"itemSeq":1,"title":"健腹轮（肩屈+背阔激活）","reason":"手腕勾起、肘抬高；呼气推起来，感受背阔肌的拉伸与肩屈能力；该动作在肩伸位并同时训练内旋能力；站姿太难可以退阶；训练前热身和居家训练都建议加上。","categoryKey":"warmup","categoryTitle":"热身","matched":false,"matchStatus":"unmatched","matchedExerciseId":null,"name":null,"name_zh":null,"body_part_id":null,"equipment_id":null,"exercise_type":null,"image_name":null,"video_name":null,"sourceVideoId":"BV1GaWXz1ExX","source_video_id":"BV1GaWXz1ExX","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/2ab40d607fa953fa231e05bf8034069d44e70da2.jpg","durationSec":548,"sourceTimeText":"01:48","sourceTimeSec":108,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2,
          "items": [
            {"id":1012,"itemSeq":2,"title":"直臂下压（髋伸位变式）","reason":"在髋伸位而不是髋屈位做直臂下压（器械在髋屈位，髋伸位更完整）；把髋顶高并保持，起时不要起太多，选择可控幅度；吸气下、呼气起，全程感受背阔肌拉伸；想更极致可单侧练（下肢转、上肢不转）；过程中不要把气全吐掉，用气保护肩关节韧带。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1688,"name":"Cable Straight Arm Pulldown","name_zh":"绳索直臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02371101-Cable-Straight-Arm-Pulldown-(with-rope)_Back-FIX_small.png","video_name":"02371201-Cable-Straight-Arm-Pulldown-(with-rope)_Back.mp4","sourceVideoId":"BV1GaWXz1ExX","source_video_id":"BV1GaWXz1ExX","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/2ab40d607fa953fa231e05bf8034069d44e70da2.jpg","durationSec":548,"sourceTimeText":"02:39","sourceTimeSec":159,"isRecommended":true},
            {"id":1013,"itemSeq":3,"title":"宽距高位下拉（主动伸肘版）","reason":"以宽距为主；桡侧发力以增大肩关节腔空间；向上放回时主动把肘伸直，不要靠弹回；收腹稳定腰椎与骨盆、挺胸让胸椎伸展；从桡侧→肘关节主动参与→肩胛骨→胸椎→腰椎→骨盆，整条筋膜链一起稳定。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3487,"name":"Cable Bar Lateral Pulldown","name_zh":"宽握高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"22471101-Cable-Bar-Lateral-Pulldown-(female)_Back_small.png","video_name":"22471201-Cable-Bar-Lateral-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1GaWXz1ExX","source_video_id":"BV1GaWXz1ExX","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/2ab40d607fa953fa231e05bf8034069d44e70da2.jpg","durationSec":548,"sourceTimeText":"07:09","sourceTimeSec":429,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 5,
      "curatorId": 1,
      "title": "焚决背部之坐姿绳索划船，以及两个很重要的上肢热身动作，希望大家把训练融会贯通",
      "description": null,
      "coverUrl": "https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg",
      "durationSec": 598,
      "viewCount": 74373,
      "likeCount": 3437,
      "sourceVideoId": "BV1cK1aBBEBd",
      "source_video_id": "BV1cK1aBBEBd",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1cK1aBBEBd",
      "itemCount": 5,
      "totalItemCount": 5,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 3
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 3,
          "items": [
            {"id":1014,"itemSeq":1,"title":"蜘蛛式","reason":"手撑在身后（肩伸位），小臂保持旋后、手掌撑直，把身体向上顶高；吸气后呼气维持不要掉下来；进阶可在膝盖位置夹泡沫轴，激活深层腹内/外斜肌；目的是打开肩伸、改善背阔肌功能。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4184,"name":"Single Arm Scapula Push up","name_zh":"单臂肩胛撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29461101-Single-Arm-Scapula-Push-up_Scapula_small.png","video_name":"29461201-Single-Arm-Scapula-Push-up_Back_.mp4","sourceVideoId":"BV1cK1aBBEBd","source_video_id":"BV1cK1aBBEBd","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg","durationSec":598,"sourceTimeText":"01:12","sourceTimeSec":72,"isRecommended":true},
            {"id":1015,"itemSeq":2,"title":"单侧蜘蛛式＋哑铃旋转","reason":"单手撑起身体，另一手持哑铃做旋转，眼睛盯住哑铃；激活躯干旋转功能，释放肌张力失衡，改善身体紧张；可把旋转模式加入日常训练。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4184,"name":"Single Arm Scapula Push up","name_zh":"单臂肩胛撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29461101-Single-Arm-Scapula-Push-up_Scapula_small.png","video_name":"29461201-Single-Arm-Scapula-Push-up_Back_.mp4","sourceVideoId":"BV1cK1aBBEBd","source_video_id":"BV1cK1aBBEBd","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg","durationSec":598,"sourceTimeText":"01:12","sourceTimeSec":72,"isRecommended":true},
            {"id":1016,"itemSeq":3,"title":"凳上肘屈伸","reason":"手肘搭在平板凳上，手腕、手肘、肩保持在同一平面，尽量五指伸直；重心后移、屁股向后坐；再做肘屈伸并尽量伸直；标准时手会抖得很厉害，说明对肩袖与筋膜要求高。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1cK1aBBEBd","source_video_id":"BV1cK1aBBEBd","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg","durationSec":598,"sourceTimeText":"04:24","sourceTimeSec":264,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2,
          "items": [
            {"id":1017,"itemSeq":4,"title":"对握窄握坐姿划船（肩胛后缩版）","reason":"对握窄握；腿蹬住，大腿后侧有发力感以稳定骨盆；夹肘向腰后方向滑，同时做肩胛主动后缩；挺胸、胸向前，胸口抵住靠背不要顶腰；回放时保持挺胸与后缩到位；练主动肩胛后缩，避免站立位背显薄。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1cK1aBBEBd","source_video_id":"BV1cK1aBBEBd","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg","durationSec":598,"sourceTimeText":"07:03","sourceTimeSec":423,"isRecommended":true},
            {"id":1018,"itemSeq":5,"title":"对握窄握坐姿划船（展背含胸版）","reason":"含胸＝展背状态下拉开肘去做划船；与挺胸夹肘版是两种不同模式，含胸不是弯腰含胸；这一版主要练背的外延（背阔肌外延）。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1cK1aBBEBd","source_video_id":"BV1cK1aBBEBd","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/9aba95c878bc0e678d8ffa8802a4e68f5e296a07.jpg","durationSec":598,"sourceTimeText":"07:03","sourceTimeSec":423,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 6,
      "curatorId": 1,
      "title": "个人最推荐的变式高位下拉，一定要作为主项训练来",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/3c8036e9cf6b0cc56195e766774301044a32663f.jpg",
      "durationSec": 443,
      "viewCount": 177342,
      "likeCount": 5764,
      "sourceVideoId": "BV1dnkmBaEyo",
      "source_video_id": "BV1dnkmBaEyo",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1dnkmBaEyo",
      "itemCount": 3,
      "totalItemCount": 3,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2,
          "items": [
            {"id":1019,"itemSeq":1,"title":"绳索三头下压（握绳索尾端）","reason":"手握住绳索尾端不用把手，抬高手腕，用食指/虎口发力；手臂伸直并保持，手腕不要掉下来；放回时不要完全松掉，把三头锁死；深吸一口气维持；既激活三头也提升肩关节内旋能力。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4289,"name":"Cable Incline Pushdown","name_zh":"绳索上斜下压","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"30511101-Cable-Incline-Pushdown-(female)_Back_small.png","video_name":"30511201-Cable-Incline-Pushdown-(female)_Back_.mp4","sourceVideoId":"BV1dnkmBaEyo","source_video_id":"BV1dnkmBaEyo","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/3c8036e9cf6b0cc56195e766774301044a32663f.jpg","durationSec":443,"sourceTimeText":"02:45","sourceTimeSec":165,"isRecommended":true},
            {"id":1020,"itemSeq":2,"title":"凳上肘屈伸","reason":"手放在凳子上，五指伸直；重心后推、肩胛骨撑起来，肩胛上下时是向后起而不是向前塌；再做肘屈伸，手肘往里收；前锯肌连着背阔肌外延发力，三头与背都会充血。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1dnkmBaEyo","source_video_id":"BV1dnkmBaEyo","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/3c8036e9cf6b0cc56195e766774301044a32663f.jpg","durationSec":443,"sourceTimeText":"02:45","sourceTimeSec":165,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1,
          "items": [
            {"id":1021,"itemSeq":3,"title":"中距对握高位下拉","reason":"中距对握，握距约肩宽 1.2 倍；身体保持中立位、绝对不要后仰；收紧腹肌后再拉，拉到最紧；放回全程时腹肌也要收紧；动作幅度必须做到位以募集更多神经单元；拉伸感强，是博主最推荐、建议作为主项训练的动作。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1dnkmBaEyo","source_video_id":"BV1dnkmBaEyo","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/3c8036e9cf6b0cc56195e766774301044a32663f.jpg","durationSec":443,"sourceTimeText":"04:36","sourceTimeSec":276,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 7,
      "curatorId": 1,
      "title": "焚决系列之背部跟练，细节很多，希望大家能好好练习，保持进步，加油！！",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg",
      "durationSec": 1597,
      "viewCount": 174550,
      "likeCount": 7392,
      "sourceVideoId": "BV1eVm7BWELV",
      "source_video_id": "BV1eVm7BWELV",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1eVm7BWELV",
      "itemCount": 8,
      "totalItemCount": 8,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 3
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 5
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 3,
          "items": [
            {"id":1022,"itemSeq":1,"title":"跪姿肘屈伸（近固定）","reason":"手肘搭在凳子上，掌心向上（相对更难），重心向后一推让背先发力；吸气后维持住，做肘屈肘伸；幅度不要下到底，保证背部持续张力，肩胛骨始终顶起来；标准时手会发抖。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"00:21","sourceTimeSec":21,"isRecommended":true},
            {"id":1023,"itemSeq":2,"title":"凳上肘屈伸（远固定）","reason":"手放在凳子上，把肩胛骨推出去；下去时是向后下、起来时向后起，肩胛骨全程不能掉下去；尽量把肘伸直，五指伸直；太难就退阶做跪姿。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"02:18","sourceTimeSec":138,"isRecommended":true},
            {"id":1024,"itemSeq":3,"title":"坐姿颈后三头臂屈伸（肩胛专项）","reason":"脚蹬住或勾住前方固定物，上肢微微后仰；大臂不要打开、肘往里收，起时不要完全起来、留 1/3 距离；做的时候肩胛骨向前引（类似扩背/腹肌前顶的感觉），注意力放在肩胛骨而不是三头；可以改善肱骨前移、肩膀弹响与肩痛。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":2057,"name":"Lever T bar Row","name_zh":"坐姿臂伸展","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"06061101-Lever-T-bar-Row-(plate-loaded)_Back-AFIX_small.png","video_name":"06061201-Lever-T-bar-Row-(plate-loaded)_Back.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"03:12","sourceTimeSec":192,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 5,
          "items": [
            {"id":1025,"itemSeq":4,"title":"反手（反握）高位下拉","reason":"握距与肩同宽、全握；半卧位；先拉下来再深吸一口气让背预先发力，肘往里收；向上放回时务必收紧腹肌；一旦后仰下背部就练不到，稍微前倾更好；挺胸和收腹两点都要做到，下拉必须到位。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4845,"name":"Reverse Grip Machine Lat Pulldown","name_zh":"反握高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"36151101-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back_small.png","video_name":"36151201-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"05:18","sourceTimeSec":318,"isRecommended":true},
            {"id":1026,"itemSeq":5,"title":"中距对握划船（肩胛后缩版）","reason":"练中背与上背；与前一个划船姿势一致但以肩胛骨为主动发力点；重心中立，向两侧做肩胛后缩，不放到底、放到 2/3 位置；收紧核心、头不要往前跑、腰的位置固定住不顶腰；不要后仰，要留 1/3。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"07:36","sourceTimeSec":456,"isRecommended":true},
            {"id":1027,"itemSeq":6,"title":"坐姿绳索划船（对握窄握）","reason":"对握窄握；脚用力蹬凳子维持骨盆与腰椎稳定，大腿后侧发力；拉之前先让背阔肌预先发力再深吸气；身体微微前倾，往斜下方拉而不是向上提；下巴后收维持；放到背阔肌松掉的位置就停，可以带一点肩胛后缩；重的话用递减组而不是直接放弃。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"07:42","sourceTimeSec":462,"isRecommended":true},
            {"id":1028,"itemSeq":7,"title":"中距对握高位下拉","reason":"中距对握；拉下来后维持重心微微前倾，收到嘴/鼻子位置即可（不要为了追求幅度往下拉）；向上不要放到底，留一点距离；收腹、绝不后仰；避免扣肩与耸肩；做的时候一定要找到肩胛骨上回旋的拉伸感。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"13:42","sourceTimeSec":822,"isRecommended":true},
            {"id":1029,"itemSeq":8,"title":"直臂下压（屈髋伸髋变式：上下背同时练）","reason":"直臂下压的屈髋伸髋变式，上下背同时练；握距约肩宽 1.2 倍，直杆也可以，半握；手腕微微抬高让背预先发力（否则肩疼三头酸）；重心微前倾，屈髋伸髋时把背收紧；不要后仰，保持中立位，不要过分含胸；深吸气后下压，背一定要收到最紧。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1688,"name":"Cable Straight Arm Pulldown","name_zh":"绳索直臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02371101-Cable-Straight-Arm-Pulldown-(with-rope)_Back-FIX_small.png","video_name":"02371201-Cable-Straight-Arm-Pulldown-(with-rope)_Back.mp4","sourceVideoId":"BV1eVm7BWELV","source_video_id":"BV1eVm7BWELV","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/47056bcbe259ef8070ca032357172c3b08affcf1.jpg","durationSec":1597,"sourceTimeText":"19:24","sourceTimeSec":1164,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 8,
      "curatorId": 1,
      "title": "焚决之肩后束训练以及热身动作教学",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/5a1bf0eb0b98014bc8eb608f4d22187c60931fb6.jpg",
      "durationSec": 597,
      "viewCount": 135782,
      "likeCount": 5246,
      "sourceVideoId": "BV1FL2MBME3G",
      "source_video_id": "BV1FL2MBME3G",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1FL2MBME3G",
      "itemCount": 3,
      "totalItemCount": 3,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2,
          "items": [
            {"id":1030,"itemSeq":1,"title":"仰卧哑铃外旋推（肩袖激活）","reason":"仰卧在地，用轻哑铃，手腕尽量靠近地面再推起，全程外旋位，有点像推肩但阻力作用在肩袖；核心收紧、腰贴地肋骨不翘起，做慢一点；下巴低、头枕地发力对抗地面；多次数感受肩袖，改善肩弹响。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4317,"name":"Dumbbell lying external shoulder rotation","name_zh":"哑铃仰卧肩外旋","body_part_id":"4","equipment_id":"4","exercise_type":"weight_reps","image_name":"30791101-Dumbbell-lying-external-shoulder-rotation-(female)_Back_small.png","video_name":"30791201-Dumbbell-Lying-External-Shoulder-Rotation-(female).mp4","sourceVideoId":"BV1FL2MBME3G","source_video_id":"BV1FL2MBME3G","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/5a1bf0eb0b98014bc8eb608f4d22187c60931fb6.jpg","durationSec":597,"sourceTimeText":"00:18","sourceTimeSec":18,"isRecommended":true},
            {"id":1031,"itemSeq":2,"title":"泡沫轴枕下反支撑（挺胸激活）","reason":"泡沫轴垫在枕骨下方一点，用深层核心（竖脊肌）把身体撑离地面，自然形成挺胸状态，锻炼进气系统与颈椎/腰椎控制；对颈椎压力较大，能力不足时先撑起来即可。","categoryKey":"warmup","categoryTitle":"热身","matched":false,"matchStatus":"unmatched","matchedExerciseId":null,"name":null,"name_zh":null,"body_part_id":null,"equipment_id":null,"exercise_type":null,"image_name":null,"video_name":null,"sourceVideoId":"BV1FL2MBME3G","source_video_id":"BV1FL2MBME3G","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/5a1bf0eb0b98014bc8eb608f4d22187c60931fb6.jpg","durationSec":597,"sourceTimeText":"03:03","sourceTimeSec":183,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1,
          "items": [
            {"id":1032,"itemSeq":3,"title":"俯身哑铃后束提拉","reason":"三角肌后束训练只做这一个就够；身体俯身、大腿后侧发力维持骨盆稳定；大臂内旋向前提、肘向远端方向走，不要把肘向前顶；下少抬多，先把肩胛骨控制好再抬高一点；区分「抬肩」还是「抬肩胛骨」；可以先空着做激活再上重量，也可以找搭档拉着肘向远端抬。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV1FL2MBME3G","source_video_id":"BV1FL2MBME3G","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/5a1bf0eb0b98014bc8eb608f4d22187c60931fb6.jpg","durationSec":597,"sourceTimeText":"04:45","sourceTimeSec":285,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 9,
      "curatorId": 1,
      "title": "背部训练感受不好，怎么安排动作和训练思路！！",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/bab6e9f516e7c22c8d1d80089e832f2d0dd33d95.jpg",
      "durationSec": 836,
      "viewCount": 112105,
      "likeCount": 6993,
      "sourceVideoId": "BV1Jkp16QE7V",
      "source_video_id": "BV1Jkp16QE7V",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1Jkp16QE7V",
      "itemCount": 2,
      "totalItemCount": 2,
      "categories": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2
        }
      ],
      "categoryTags": [
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2,
          "items": [
            {"id":1033,"itemSeq":1,"title":"半程高位下拉（肩胛下沉+背阔内收）","reason":"只做肩胛骨下沉与背阔内收这两个功能、不做上回旋；中等重量、20~25 次，不靠它增肌；肘往下垂而不是往后拉，从一个位置开始拉到底稍微停顿一下，全程保持张力；能回多少取决于背阔肌是否完整，所以用对握或半反手（不要全反手，小臂旋后容易受限）；可以每天练、练背前当热身基本功。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":2030,"name":"Lever Front Pulldown","name_zh":"高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"05791101-Lever-Front-Pulldown_Back_small.png","video_name":"05791201-Lever-Front-Pulldown_Back.mp4","sourceVideoId":"BV1Jkp16QE7V","source_video_id":"BV1Jkp16QE7V","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/bab6e9f516e7c22c8d1d80089e832f2d0dd33d95.jpg","durationSec":836,"sourceTimeText":"01:39","sourceTimeSec":99,"isRecommended":true},
            {"id":1034,"itemSeq":2,"title":"髋伸位单臂直臂下压（肩伸带一点旋转）","reason":"站姿弓步，一手撑住支撑物，髋伸位做肩伸并带一点点旋转；在尾端收紧并稍微停顿；中低强度、每边 20~30 次都可以，作为基本功可以天天练；身体姿势做得好不好直接决定背阔肌能不能发力，明显比全程大重量更精准。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1688,"name":"Cable Straight Arm Pulldown","name_zh":"绳索直臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02371101-Cable-Straight-Arm-Pulldown-(with-rope)_Back-FIX_small.png","video_name":"02371201-Cable-Straight-Arm-Pulldown-(with-rope)_Back.mp4","sourceVideoId":"BV1Jkp16QE7V","source_video_id":"BV1Jkp16QE7V","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/bab6e9f516e7c22c8d1d80089e832f2d0dd33d95.jpg","durationSec":836,"sourceTimeText":"10:30","sourceTimeSec":630,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 10,
      "curatorId": 1,
      "title": "器械系列之单手下拉动作讲解，以及平替动作安排，希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i0.hdslb.com/bfs/archive/e728accbdbb3f49fabd6beb68e5755392ca512f7.jpg",
      "durationSec": 987,
      "viewCount": 49008,
      "likeCount": 3038,
      "sourceVideoId": "BV1aexh6rErc",
      "source_video_id": "BV1aexh6rErc",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1aexh6rErc",
      "itemCount": 2,
      "totalItemCount": 2,
      "categories": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2
        }
      ],
      "categoryTags": [
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 2,
          "items": [
            {"id":1035,"itemSeq":1,"title":"单臂偏反手高位下拉（独立器械）","reason":"独立器械（单臂下拉机）可以做全项训练；握法偏反手但不完全反手（小臂旋后受限），半握以靠近尺侧发力；手腕往里扣、手肘稍微往里收；最关键的是手肘往下发力而不是完全往后拉，下沉+内收才有下背阔；放回不要放太高，放到背阔肌还能保持张力就行；可以稍微侧屈一点点，保持躯干中立不顶腰。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4793,"name":"Cable One Arm Pulldown","name_zh":"绳索单臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"35631101-Cable-One-Arm-Pulldown_Back_small.png","video_name":"35631201-Cable-One-Arm-Pulldown_Back_.mp4","sourceVideoId":"BV1aexh6rErc","source_video_id":"BV1aexh6rErc","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/e728accbdbb3f49fabd6beb68e5755392ca512f7.jpg","durationSec":987,"sourceTimeText":"00:42","sourceTimeSec":42,"isRecommended":true},
            {"id":1036,"itemSeq":2,"title":"绳索单臂下拉（滑轮放低的变式）","reason":"没有独立器械时用绳索替代：滑轮位置决定动作模式——位置越高越接近高位下拉，滑轮往下放到低处会变成水平划船模式，更趋向练下背阔；骨盆微微前倾但不顶腰，保持脊柱伸展。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4793,"name":"Cable One Arm Pulldown","name_zh":"绳索单臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"35631101-Cable-One-Arm-Pulldown_Back_small.png","video_name":"35631201-Cable-One-Arm-Pulldown_Back_.mp4","sourceVideoId":"BV1aexh6rErc","source_video_id":"BV1aexh6rErc","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i0.hdslb.com/bfs/archive/e728accbdbb3f49fabd6beb68e5755392ca512f7.jpg","durationSec":987,"sourceTimeText":"12:09","sourceTimeSec":729,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 11,
      "curatorId": 1,
      "title": "居家力量训练，背部和二头肌的跟练，希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg",
      "durationSec": 1141,
      "viewCount": 143999,
      "likeCount": 5825,
      "sourceVideoId": "BV1oEwZzVEP4",
      "source_video_id": "BV1oEwZzVEP4",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1oEwZzVEP4",
      "itemCount": 6,
      "totalItemCount": 6,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2,
          "items": [
            {"id":1037,"itemSeq":1,"title":"平板支撑（手抱头·肘位可前后调）","reason":"手抱住头，肘往前放更难、往后放更简单，按自己能力选；撑住后吸气、呼气时躯干不要掉下去，尽量呼长一点；每组能做 10 个呼吸最好；训练肩胛骨外旋/外展能力，很多体态问题都能改善。","categoryKey":"warmup","categoryTitle":"热身","matched":false,"matchStatus":"unmatched","matchedExerciseId":null,"name":null,"name_zh":null,"body_part_id":null,"equipment_id":null,"exercise_type":null,"image_name":null,"video_name":null,"sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"00:51","sourceTimeSec":51,"isRecommended":true},
            {"id":1038,"itemSeq":2,"title":"平板支撑动态前后移动（拉锯式）","reason":"在平板支撑位置做前后移动；肩胛骨始终向上顶起不能掉下去，掉下去肩胛就松了、容易含胸还会影响睡眠；尽量做久一点。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4199,"name":"Plank Push-Up Row","name_zh":"平板支撑推举划船","body_part_id":"4,2","equipment_id":"4","exercise_type":"weight_reps","image_name":"29611101-Plank-Push-Up-Row_HIIT_small.png","video_name":"29611201-Push-up-Row.mp4","sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"00:51","sourceTimeSec":51,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4,
          "items": [
            {"id":1039,"itemSeq":3,"title":"健腹轮（跪姿起步）","reason":"很多人以为健腹轮只练腹，其实可以练背；先用跪姿（站姿太难），带弹力的也行；手腕要撑起来、肘往上抬高一点不要掉下去；吸气往前、呼气起来，全程保持持续张力；肩胛骨先撑起来再维持住、不要去挤肩胛骨；重心整体往前推再回来，不是撅着屁股做。","categoryKey":"training","categoryTitle":"背部动作","matched":false,"matchStatus":"unmatched","matchedExerciseId":null,"name":null,"name_zh":null,"body_part_id":null,"equipment_id":null,"exercise_type":null,"image_name":null,"video_name":null,"sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"04:03","sourceTimeSec":243,"isRecommended":true},
            {"id":1040,"itemSeq":4,"title":"哑铃单手划船（支撑划船）","reason":"撑着家用凳子稳定躯干，用后侧发力稳定身体再做四肢动作；一定要把气吸满再向上提；向上提、向下往肚脐/屁股位置滑，不是往胸口拉（顺着肌纤维方向）；上起来略快、下放略慢，全程都要持续感到背发力；另一侧同样。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3721,"name":"Dumbbell Bent Over Row","name_zh":"哑铃单臂划船","body_part_id":"4","equipment_id":"4","exercise_type":"weight_reps","image_name":"24821101-Dumbbell-Bent-Over-Row-(female)_Back_small.png","video_name":"24821201-Dumbbell-Bent-Over-Row-(female)_Back.mp4","sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"06:57","sourceTimeSec":417,"isRecommended":true},
            {"id":1041,"itemSeq":5,"title":"引体向上（退阶：弹力带辅助 / 蹦上去慢慢下来）","reason":"握距大约肩宽 1.5 倍；做不了就用退阶——抓着引体架蹦上去慢慢下来，或用弹力带套在架上双脚踩住做辅助引体；上拉慢、下放稍快，把节奏感掌握好；引体比较均衡，做的时候背已经有感觉就会引导背部发力。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":112,"name":"Chin-ups","name_zh":"引体向上","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"02531101-Chin-ups-(narrow-parallel-grip)_Back_small.png","video_name":"02531201-Chin-ups-(narrow-parallel-grip)_Back.mp4","sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"10:42","sourceTimeSec":642,"isRecommended":true},
            {"id":1042,"itemSeq":6,"title":"双手哑铃俯身划船","reason":"两脚打开、脚尖朝前，俯身后保持俯身；往上顶胸、不要去挤肩胛骨（挤了不容易练出来还影响脊柱）；深吸一口气、不要弯腰；手臂约 45 度夹角往中背部提，不要往身体正后方也不要向上提（那会练到斜方肌）；上提略快、下放略慢。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":121,"name":"Bent Over Row","name_zh":"俯身划船","body_part_id":"4","equipment_id":"4","exercise_type":"weight_reps","image_name":"02931101-Dumbbell-Bent-Over-Row_Back-FIX_small.png","video_name":"02931201-Dumbbell-Bent-Over-Row_Back-FIX_.mp4","sourceVideoId":"BV1oEwZzVEP4","source_video_id":"BV1oEwZzVEP4","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/a789c8f34305d9fc3fea69eb9cb8f08de29642ad.jpg","durationSec":1141,"sourceTimeText":"13:18","sourceTimeSec":798,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 12,
      "curatorId": 1,
      "title": "哑铃划船，哑铃反飞鸟动作教学，希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/c11f8923fb865ba4cc21722ba29a843309091f71.jpg",
      "durationSec": 1171,
      "viewCount": 201172,
      "likeCount": 9436,
      "sourceVideoId": "BV1E8un61EVg",
      "source_video_id": "BV1E8un61EVg",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1E8un61EVg",
      "itemCount": 2,
      "totalItemCount": 2,
      "categories": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 1
        }
      ],
      "categoryTags": [
        "背部动作",
        "肩后束动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 1,
          "items": [
            {"id":1043,"itemSeq":1,"title":"哑铃划船（单臂支撑式）","reason":"哑铃划船属于划船类里较难的一种，对后侧（下肢后侧）支撑要求高；起始位背是松的，必须刻意让背预先发力；从有张力的位置往回放、保证背阔肌持续发力；同侧手撑哑铃凳、异侧手持铃，腿交叉放后侧支撑更稳；动作中保持抗侧屈+沉肩，不要出现侧屈；负重太重时收不紧背、又抬得高，损伤风险大；目标肌肉发力明显且姿势稳定时可以稍微带一点甩。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3721,"name":"Dumbbell Bent Over Row","name_zh":"哑铃单臂划船","body_part_id":"4","equipment_id":"4","exercise_type":"weight_reps","image_name":"24821101-Dumbbell-Bent-Over-Row-(female)_Back_small.png","video_name":"24821201-Dumbbell-Bent-Over-Row-(female)_Back.mp4","sourceVideoId":"BV1E8un61EVg","source_video_id":"BV1E8un61EVg","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/c11f8923fb865ba4cc21722ba29a843309091f71.jpg","durationSec":1171,"sourceTimeText":"00:03","sourceTimeSec":3,"isRecommended":true}
          ]
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 1,
          "items": [
            {"id":1044,"itemSeq":2,"title":"哑铃反飞鸟（俯身位·水平外展）","reason":"用轻哑铃做反飞鸟（水平外展）；顶起来做（胸椎顶起）三角肌后束更孤立，正手（内旋位）效率更高；幅度做大收益高但关节压力大，做到「抬高还没有压力」；起始位不要放太低（那里没有肌肉发力），从有预发力的位置开始；可以配合肩胛后缩一起做（孤立中找联动），肩会更安全；屈髋位做（用屈髋而不是脊柱屈）能保证核心发力。","categoryKey":"rear_delt","categoryTitle":"肩后束动作","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV1E8un61EVg","source_video_id":"BV1E8un61EVg","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/c11f8923fb865ba4cc21722ba29a843309091f71.jpg","durationSec":1171,"sourceTimeText":"10:30","sourceTimeSec":630,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 13,
      "curatorId": 1,
      "title": "高位下拉动作讲解，希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg",
      "durationSec": 1022,
      "viewCount": 351919,
      "likeCount": 18710,
      "sourceVideoId": "BV14QKF6FEkP",
      "source_video_id": "BV14QKF6FEkP",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV14QKF6FEkP",
      "itemCount": 4,
      "totalItemCount": 4,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 1,
          "items": [
            {"id":1045,"itemSeq":1,"title":"反飞鸟的颈部中立要点","reason":"做反飞鸟时特别容易把头往前探，伸太多会引起肩颈紧张；可以眼睛盯着一个固定物体、保持眼球稳定，保证颈椎不前伸；这是反飞鸟动作的通用技术要点。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV14QKF6FEkP","source_video_id":"BV14QKF6FEkP","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg","durationSec":1022,"sourceTimeText":"00:21","sourceTimeSec":21,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 3,
          "items": [
            {"id":1046,"itemSeq":2,"title":"宽距正手高位下拉","reason":"宽距正手主要练肩胛骨的上下回旋；全握，脚和膝盖同时发力再拉；吸气挺胸、躯干中立、挺胸不挺腰；拉到下巴/嘴的位置，不要整个人往上送；不要后仰，往下（不后仰）拉到下巴位置刺激更强；同时练到肩胛后缩+下回旋。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3487,"name":"Cable Bar Lateral Pulldown","name_zh":"宽握高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"22471101-Cable-Bar-Lateral-Pulldown-(female)_Back_small.png","video_name":"22471201-Cable-Bar-Lateral-Pulldown-(female)_Back.mp4","sourceVideoId":"BV14QKF6FEkP","source_video_id":"BV14QKF6FEkP","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg","durationSec":1022,"sourceTimeText":"01:51","sourceTimeSec":111,"isRecommended":true},
            {"id":1047,"itemSeq":3,"title":"对握高位下拉","reason":"对握介于宽距正手与反手之间，是「万金油」选择，关节压力比较小，所以博主最推荐；肘的位置比较平均，不容易出现肩膀不舒服；做法与宽距一样：挺胸不挺腰、躯干中立、向下发力、收紧背阔肌。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV14QKF6FEkP","source_video_id":"BV14QKF6FEkP","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg","durationSec":1022,"sourceTimeText":"08:03","sourceTimeSec":483,"isRecommended":true},
            {"id":1048,"itemSeq":4,"title":"反手高位下拉","reason":"反手更趋向肩伸与外旋，对小臂旋后要求高，旋后受限的人容易觉得小臂酸、手腕不舒服，需要练；肩屈能力不够可以稍微后仰（对肩要求小），想募集更多就前倾、禁止后仰；向下发力收紧背阔肌最关键。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4845,"name":"Reverse Grip Machine Lat Pulldown","name_zh":"反握高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"36151101-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back_small.png","video_name":"36151201-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back.mp4","sourceVideoId":"BV14QKF6FEkP","source_video_id":"BV14QKF6FEkP","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg","durationSec":1022,"sourceTimeText":"08:45","sourceTimeSec":525,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 14,
      "curatorId": 1,
      "title": "新系列来喽，保姆级私教视角之背部训练！！希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg",
      "durationSec": 2952,
      "viewCount": 526692,
      "likeCount": 28683,
      "sourceVideoId": "BV1HR7o6CE8q",
      "source_video_id": "BV1HR7o6CE8q",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1HR7o6CE8q",
      "itemCount": 7,
      "totalItemCount": 7,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 5
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 2,
          "items": [
            {"id":1049,"itemSeq":1,"title":"健腹轮（肩胛稳定热身·含退阶替代）","reason":"背部训练第一热身动作，博主讲“健腹轮的教学”：五指伸直、重心前后移动、顶起来时肩胛参与更多，腋下前锯肌位置与下背部外沿都要参与，幅度不宜过大；手臂/小臂/手腕参与会多，无健腹轮可用“手撑平板凳、肩胛顶起”的退阶替代（手不参与、小臂不易酸）。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4367,"name":"Scapula Retraction Protraction","name_zh":"肩胛骨回缩前伸","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"31291101-Scapula-Retraction-Protraction_small.png","video_name":"31291201-Scapula-Retraction-Protraction.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"01:57","sourceTimeSec":117,"isRecommended":true},
            {"id":1050,"itemSeq":2,"title":"肩胛稳定支撑（平板凳支撑·顶起）","reason":"第二热身动作，博主原话“这个动作虽然不知道叫什么”：双手（或小臂）支撑平板凳，吸气、把重心前移会更难，顶起来时肩胛上抬外展、核心全程发力，幅度不要太大；重点是肩胛骨稳定与前锯肌激活，为后面所有拉类动作打底。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4367,"name":"Scapula Retraction Protraction","name_zh":"肩胛骨回缩前伸","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"31291101-Scapula-Retraction-Protraction_small.png","video_name":"31291201-Scapula-Retraction-Protraction.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"07:06","sourceTimeSec":426,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 5,
          "items": [
            {"id":1051,"itemSeq":3,"title":"直立位高位下拉","reason":"第一个正式动作，博主定位为背阔肌“偏向心”的直立位下拉：身体向后站一点，下拉时向下发力并向后缩，背阔肌收得很紧；可以选择半卧位（博主更推荐半卧）；往上放时手腕要扣住不松手，先把肌肉收紧再做动作；全程肩胛保持稳定，肩胛前顶或侧屈都会让背的受力变差；组间 2~3 分钟。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":2030,"name":"Lever Front Pulldown","name_zh":"高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"05791101-Lever-Front-Pulldown_Back_small.png","video_name":"05791201-Lever-Front-Pulldown_Back.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"08:12","sourceTimeSec":492,"isRecommended":true},
            {"id":1052,"itemSeq":4,"title":"单手绳索划船（过渡技术练习）","reason":"博主明确说“第二个动作不算正式动作，也不算激活动作”，是过渡性的技术练习：另一只手撑住固定（这只手的作用是稳定），一般从上往斜下放，水平面划船相对更简单（很多人肩屈受限）；拉动时稍微收肘、别放太多，微微反手一点点即可（不要正手），拉到位有小的停顿；全程对抗侧屈、不要旋转，身体容易侧屈要用抗侧屈对抗它；坐姿时脚要蹬住稳住骨盆。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"11:27","sourceTimeSec":687,"isRecommended":true},
            {"id":1053,"itemSeq":5,"title":"对握高位下拉（偏外45°）","reason":"第三个动作：在高位下拉上做调整，对握并偏外 45°，适合小臂旋后（外旋）受限的人；带一点外旋后动作更趋向矢状面（肩屈/肩伸），背部效率更高；博主推荐对握高位下拉；不要后仰，改成中立位微微前倾，让核心（腹肌）主动发力，避免肋骨外翻、变成腹直肌代偿；肩胛控制差的人容易往前扣肩，要把肩胛往里收、肩胛外沿拉伸感更强；向上放时屁股稳定、重量不要过重。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"19:06","sourceTimeSec":1146,"isRecommended":true},
            {"id":1054,"itemSeq":6,"title":"单臂绳索高位下拉（博主称“绳索全肩区下压”）","reason":"最后一个正式动作，博主原话“绳索的全肩区的下压、单手的”，行程比较大、难度较高：手腕保持中立并稍微带一点外旋（放回时也不要把手腕旋成肉旋），吸气让肩胛发力；因为肩屈幅度比较大，可以微后仰到中立位，保持背预先发力、胸口往后推；不要有侧屈，也不要旋转，躯干保持稳定，收紧后有一个小停顿；注意身体重心微微向后推才能收得更紧。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4793,"name":"Cable One Arm Pulldown","name_zh":"绳索单臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"35631101-Cable-One-Arm-Pulldown_Back_small.png","video_name":"35631201-Cable-One-Arm-Pulldown_Back_.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"35:03","sourceTimeSec":2103,"isRecommended":true},
            {"id":1055,"itemSeq":7,"title":"坐姿绳索肩胛后缩（小龙门架）","reason":"最后一块内容，博主说“是练我们中背的、中间的那一块”：坐平板凳（贴住凳子让人更平）、用小龙门架做肩胛后缩；重点是“顶肋”——肩胛后缩不能靠脊柱伸（挺胸）代替，躯干与脊柱保持不动，只做肩胛后缩，加一个小的停顿；把手打开一点，对中斜方、菱形肌、圆肌刺激很强，背阔肌参与少；中背/上背是练背的核心关键。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":28171,"name":"Sitting Scapular Adduction (male)","name_zh":"坐姿肩胛骨内收（男性）","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"69131101-Sitting-Scapular-Adduction-(male)_Back_small.png","video_name":"69131201-Sitting-Scapular-Adduction-(male)_Back_.mp4","sourceVideoId":"BV1HR7o6CE8q","source_video_id":"BV1HR7o6CE8q","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/6023db5cefb1321bb87fa367f18175344d177733.jpg","durationSec":2952,"sourceTimeText":"42:48","sourceTimeSec":2568,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 15,
      "curatorId": 1,
      "title": "三分化第二期背部，二头",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg",
      "durationSec": 5049,
      "viewCount": 203709,
      "likeCount": 6958,
      "sourceVideoId": "BV1ofdnBZEi3",
      "source_video_id": "BV1ofdnBZEi3",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1ofdnBZEi3",
      "itemCount": 8,
      "totalItemCount": 8,
      "categories": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4
        },
        {
          "key": "stretch",
          "title": "拉伸",
          "itemCount": 4
        }
      ],
      "categoryTags": [
        "背部动作",
        "拉伸"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4,
          "items": [
            {"id":1056,"itemSeq":1,"title":"对握高位下拉（钢线·调角度·偏向心）","reason":"三分化计划第一个动作：把座椅角度调到背阔肌肌纤维更顺的位置（有人做平拉，垂直对肩胛要求太高、肩屈受限的人做不了）；握法博主建议对握而不是反手，因为很多人小臂旋后能力受限，同时肩胛要配合着往下沉；前3组12次可以不到力竭，但全程张力都要在背上；不要过度后仰（会变成半肩伸、丢掉背阔的发力模式），回放时先把背拉长再放、保持张力，不要把手臂往前推出、背阔肌一放就松；进阶做法：加重量先做10次到力竭再补5次到力竭（10+5），后面再加三组10+5并略微加重量。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"00:18","sourceTimeSec":18,"isRecommended":true},
            {"id":1057,"itemSeq":2,"title":"单手器械划船（居家可换单手哑铃划船）","reason":"第二个动作：博主原话“单手的器械划船，在家做单手哑铃也行”，也提到坐姿钢线划船、马格南坐姿开肘固定器械、以及自己趴着做海豹划船都可以，核心要求是“只要是开肘的”；这个动作能很好帮助找到背的发力感，脚也是一个支点，比俯身类动作更孤立背部、对手指胸椎的活动更友好；做法是10次然后放回去停顿5秒（停顿也要在张力状态下），再做5次接近力竭；练的时候要很慢、控制好节奏；小臂容易胀是常见问题。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":47656,"name":"Cable Seated Single Arm Row","name_zh":"固定器械坐姿单臂划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"70591201-Cable-Seated-Single-Arm-Row-(female)_Back_GREEN.png","video_name":"70591201-Cable-Seated-Single-Arm-Row-(female)_Back_.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"28:03","sourceTimeSec":1683,"isRecommended":true},
            {"id":1058,"itemSeq":3,"title":"对握高位下拉（宽窄握距·肩屈需求）","reason":"第三个动作仍是下拉：握法博主建议对握而不是反手（前面三个动作里反手和对握已经很多）；握距上“宽一点会简单一点、窄一点难一点”，宽握对肩屈的要求更小、外旋会明显更多；重量范围从12次到8次都可以，尽量以动作感觉为主；下拉时身体微微后倾一点、过程中把肩胛往下推，不要放到关节最大位就停。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"51:54","sourceTimeSec":3114,"isRecommended":true},
            {"id":1059,"itemSeq":4,"title":"正握高位下拉（开肘挺胸·中下斜方）","reason":"第四个动作改用正握（因为前三个动作都是反手和对握）：要点是开肘把肘往胸前来拉、挺胸、微微后仰到中立位、躯干保持中立稳定；这样主要练到中下斜方而不是背阔肌（后倾角度越大上斜方参与越多），同时大圆肌和背阔也会有刺激；12-15次，兄弟不好找感觉；如果含胸要分清是“中立位的收胸”还是真的塌腰挺不起来。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":1696,"name":"Cable Underhand Pulldown","name_zh":"绳索掌心向下下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02451101-Cable-Underhand-Pulldown_Back_small.png","video_name":"02451201-Cable-Underhand-Pulldown_Back.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"62:45","sourceTimeSec":3765,"isRecommended":true}
          ]
        },
        {
          "key": "stretch",
          "title": "拉伸",
          "itemCount": 4,
          "items": [
            {"id":1060,"itemSeq":5,"title":"背阔肌与大腿后侧交叉伸展（吸气向上旋转）","reason":"训练后拉伸：背阔肌和大腿后侧是连在一起的，从左侧看时左手从身体右侧穿过，吸气时向上旋转，让背阔肌和股后肌都被拉开，眼睛看着手指方向，然后换另一侧。","categoryKey":"stretch","categoryTitle":"拉伸","matched":true,"matchStatus":"matched","matchedExerciseId":3089,"name":"Side Lat Stretch","name_zh":"侧背阔肌拉伸","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"18021101-Side-Lat-Stretch_Back_small.png","video_name":"18021201-Side-Lat-Stretch_Back_.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"80:09","sourceTimeSec":4809,"isRecommended":true},
            {"id":1061,"itemSeq":6,"title":"胸椎旋转伸展（配合肩屈·前锯肌）","reason":"训练后拉伸：胸和上背其实是胸椎和肩胛在做环绕，抬手时注意不要往前顶（完全下来时手在眼前就结束），不需要太大幅度；在合适的位置做十几个二十次、两组，越多越好，核心是恢复胸椎的本体感觉，并让前锯肌参与。","categoryKey":"stretch","categoryTitle":"拉伸","matched":true,"matchStatus":"matched","matchedExerciseId":3100,"name":"Standing Back Rotation Stretch","name_zh":"站立背部旋转拉伸","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"18131101-Standing-Back-Rotation-Stretch_Back_small.png","video_name":"18131201-Standing-Back-Rotation-Stretch_Back.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"80:45","sourceTimeSec":4845,"isRecommended":true},
            {"id":1062,"itemSeq":7,"title":"跪姿胸椎伸展·菱形肌与中下斜方激活","reason":"放松菱形肌和中下斜方：把胸椎的曲度激活起来，膝盖可以离开地面，吸气时向上顶高、不要掉下来；不需要做成完整的伸展式，练背更多只需要“撑起来”，吸气要撑高。","categoryKey":"stretch","categoryTitle":"拉伸","matched":true,"matchStatus":"matched","matchedExerciseId":28129,"name":"Seated Rhomboid Stretch (male)","name_zh":"坐姿菱形肌伸展（男性）","body_part_id":"4","equipment_id":"2","exercise_type":"duration","image_name":"67741101-Seated-Rhomboid-Stretch-(male)_Back_small.png","video_name":"67741201-Seated-Rhomboid-Stretch-(male)_Back_.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"82:39","sourceTimeSec":4959,"isRecommended":true},
            {"id":1063,"itemSeq":8,"title":"墙面肩胛后倾拉伸（肘部引导·前锯肌）","reason":"靠墙拉伸：面对墙用肘部贴墙引导，会带出前锯肌和肩胛骨后倾的能力，比单纯拉伸效率更高；脚和墙的距离决定难度，脚越远越难，自行斟酌站距即可。","categoryKey":"stretch","categoryTitle":"拉伸","matched":true,"matchStatus":"matched","matchedExerciseId":4183,"name":"Scapular Slide Back to Wall","name_zh":"肩胛骨滑动至墙","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29451101-Scapular-Slide-Back-to-Wall_Back_small.png","video_name":"29451201-Scapular-Slide-Back-to-Wall_Back_.mp4","sourceVideoId":"BV1ofdnBZEi3","source_video_id":"BV1ofdnBZEi3","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/2ca31298cb035c5c78414e1956454ed24cd84d3e.jpg","durationSec":5049,"sourceTimeText":"83:24","sourceTimeSec":5004,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 16,
      "curatorId": 1,
      "title": "三分化之拉日来啦，希望对大家有所帮助，谢谢大家的喜欢和支持！！",
      "description": null,
      "coverUrl": "https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg",
      "durationSec": 1572,
      "viewCount": 96961,
      "likeCount": 3632,
      "sourceVideoId": "BV1hnrWBHEu7",
      "source_video_id": "BV1hnrWBHEu7",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1hnrWBHEu7",
      "itemCount": 10,
      "totalItemCount": 10,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 4
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 2
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作",
        "肩后束动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 4,
          "items": [
            {"id":1064,"itemSeq":1,"title":"泡沫轴靠墙前锯肌对抗（肩胛后推+上推）","reason":"拉日第一个热身动作：泡沫轴抵住墙面、用小臂去对抗，先在中立位把肩胛骨向后顶开维持住（有拉伸感），再吸气把气引导到肩胛骨后侧，然后把肩胛骨向后推、再向上推；幅度很小，一旦肩胛往前往上缩就说明力松掉了；主要发力的是前锯肌（菱形肌参与不多）；单侧不适时可以用一侧手抵墙、另一手推墙来针对那一侧打开肩胛；往前站会变难。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":27373,"name":"Foam Roll Serratus Wall Slide","name_zh":"泡沫轴前锯肌墙滑","body_part_id":"4","equipment_id":"20","exercise_type":"duration","image_name":"50271101-Foam-Roll-Serratus-Wall-Slide_Back_small.png","video_name":"50271201-Foam-Roll-Serratus-Wall-Slide_Back_.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"00:48","sourceTimeSec":48,"isRecommended":true},
            {"id":1065,"itemSeq":2,"title":"跪姿肘屈伸（肩胛顶高后推·可静态）","reason":"第二个热身动作：跪姿支撑，把肩胛骨向上顶高并向后推稳住，再做肘屈肘伸；很多人做时肩膀特别酸，原因是肩胛骨顶不住还过度举手伸肘；肩胛撑不住时可以直接做静态向后推的发力，吸气维持住不要掉下来，等轻松了再加一点幅度。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"03:45","sourceTimeSec":225,"isRecommended":true},
            {"id":1066,"itemSeq":3,"title":"手腕撑凳子肩胛顶高（远固定凳上肘屈伸）","reason":"第三个热身动作：手腕撑在凳子上（远固定），肩胛骨顶高；往下、往下、往后起，全程肩胛骨不要动、只有肘在运动，再做肘屈肘伸。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47321,"name":"Lying Reverse Push-up","name_zh":"仰卧反向俯卧撑","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"64581201-Lying-Reverse-Push-up-(male)_Back__GREEN.png","video_name":"64581201-Lying-Reverse-Push-up-(male)_Back_.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"05:42","sourceTimeSec":342,"isRecommended":true},
            {"id":1067,"itemSeq":4,"title":"滑轮肩胛下肌激活（低位·大臂外展内旋）","reason":"第四个热身动作：练肩胛下肌激活。滑轮调到与手腕齐平的位置，大臂微微外展、离身体有一点距离，然后做内旋；想改善肩关节疼痛、改善肩肱节律时尽量不要让背阔肌过多参与（让背阔肌放松再做内旋），想激活背阔肌则可以展着背做；左右各做20-30次。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":1667,"name":"Cable Seated Shoulder Internal Rotation","name_zh":"绳索坐姿肩内旋","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02161101-Cable-Seated-Shoulder-Internal-Rotation_Back_small.png","video_name":"02161201-Cable-Seated-Shoulder-Internal-Rotation_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"06:33","sourceTimeSec":393,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 4,
          "items": [
            {"id":1068,"itemSeq":5,"title":"对握高位下拉（把手略宽·重心微前倾）","reason":"背部第一个正式动作，博主个人非常推荐：把手选略宽一点的（大约肩宽的1.2~1.5倍），正常握住不用考虑尺偏/桡偏；重心微微前倾、坐在斜前方一点（不要后仰，后仰会更多练到背阔肌内侧和中段，前倾则偏向背阔肌外延、打开得更宽）；不要把肩胛翘出来，向前向下发力，肘往里往下拉到鼻子和嘴巴的位置；水平比较高时肩胛可以向上回旋（拉开的感觉），但如果感受不好就正常维持、不要刻意上送。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"07:57","sourceTimeSec":477,"isRecommended":true},
            {"id":1069,"itemSeq":6,"title":"反手高位下拉","reason":"第二个动作：反手（反握）高位下拉，小臂会非常酸（重量做重时更明显）；想减少手臂酸可以用助力带，或者稍微不要那么外旋、带过来一点点（但那样就变成第一个动作了），所以博主仍建议反手握；往上放时不要翘起来，保持前倾状态，不要耸肩；收紧、把肩屈肩伸做出来；小臂旋后差的人二头肌峰会比较高，反手握顺带能练到二头。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4845,"name":"Reverse Grip Machine Lat Pulldown","name_zh":"反握高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"36151101-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back_small.png","video_name":"36151201-Reverse-Grip-Machine-Lat-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"10:12","sourceTimeSec":612,"isRecommended":true},
            {"id":1070,"itemSeq":7,"title":"窄距对握坐姿划船（滑轮从下往上走）","reason":"第三个练背动作：窄距对握的坐姿划船，用滑轮从下面往上走的那种器械；尽量保持一个平角度，更能引导背阔肌发力（也会练到上背）；脚要踩住、腿蹬紧，让大腿后侧发力稳定骨盆（否则腰间盘容易干出来），骨盆稳定后背就预先发力；深吸气，夹肘往斜下方发力，以肩伸带着肩胛骨动，而不是肩胛骨带着肩动；容易出现弯腰或头前伸，挺胸但不要顶腰，微微前屈一点点、保持相对中立，人要有向上拔高的感觉。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":336,"name":"Rope Seated Row","name_zh":"绳索坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13231101-Cable-Rope-Seated-Row_Back_small.png","video_name":"13231201-Cable-Rope-Seated-Row_Back_.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"12:36","sourceTimeSec":756,"isRecommended":true},
            {"id":1071,"itemSeq":8,"title":"开肘坐姿划船（T杠/坐姿开肘器械）","reason":"第四个动作：练的是开肘的坐姿划船，也可以用T杠；先把肩胛骨送出去让菱形肌充分拉开再拉，做肩胛后缩与外展；练的主要是中背，不要反弓腰、不要过度后仰；握法上博主先讲对握再讲正握：正握对内旋要求更高，内旋感受不好会导致三角肌后束参与过多（很多人后束大不是后束强而是内旋太差），所以建议做对握（肩膀代偿更少、上限更高）；如果内旋能力好、想把中背练强，才建议进阶到正手握。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4301,"name":"Cable Seated High Row","name_zh":"绳索高把坐姿划船","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"30631101-Cable-Seated-High-Row-(V-bar)-(female)_Back_small.png","video_name":"30631201-Cable-Seated-High-Row-(V-bar)-(female)_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"15:12","sourceTimeSec":912,"isRecommended":true}
          ]
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 2,
          "items": [
            {"id":1072,"itemSeq":9,"title":"反飞鸟（正手/正握版）","reason":"背练完后顺带练三角肌后束，博主说不要把它当成带练的动作。反飞鸟有两种模式，这是正手（正握）版：手的位置尽量与肩同高再向外展；正手相对更孤立三角肌后束，从后面能明显感受到后束；动作要领是肩带着肩胛骨动、尽量向远端发力（像侧平举一样，不要向近端内缩）、手肘要抬高；不要用肩胛骨驱动。","categoryKey":"rear_delt","categoryTitle":"肩后束动作","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"17:57","sourceTimeSec":1077,"isRecommended":true},
            {"id":1073,"itemSeq":10,"title":"反飞鸟（反手/反握版）","reason":"反飞鸟的第二种模式：反手（反握）版；反握的优势是让肩膀更平衡、得到锻炼，也可以稍微对握去缓和二头肌代偿的问题；同样要向远端发力、手肘抬高，抬肘后再做。","categoryKey":"rear_delt","categoryTitle":"肩后束动作","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV1hnrWBHEu7","source_video_id":"BV1hnrWBHEu7","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i2.hdslb.com/bfs/archive/878f9feddc3a2dcaf8ec363592a9524608043dad.jpg","durationSec":1572,"sourceTimeText":"18:21","sourceTimeSec":1101,"isRecommended":true}
          ]
        }
      ]
    },
    {
      "id": 17,
      "curatorId": 1,
      "title": "增肌三分化之背部训练计划，希望对大家有所帮助！！",
      "description": null,
      "coverUrl": "https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg",
      "durationSec": 2667,
      "viewCount": 41225,
      "likeCount": 2649,
      "sourceVideoId": "BV1zLkezEEnw",
      "source_video_id": "BV1zLkezEEnw",
      "platform": "bilibili",
      "sourceUrl": "https://www.bilibili.com/video/BV1zLkezEEnw",
      "itemCount": 13,
      "totalItemCount": 13,
      "categories": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 6
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 6
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 1
        }
      ],
      "categoryTags": [
        "热身",
        "背部动作",
        "肩后束动作"
      ],
      "curator": {
        "id": 1,
        "name": "谭成义",
        "nameEn": "Tan Chengyi",
        "platform": "bilibili",
        "avatarUrl": "https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg",
        "subscriberCount": 311932,
        "attributionText": "视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频"
      },
      "groups": [
        {
          "key": "warmup",
          "title": "热身",
          "itemCount": 6,
          "items": [
            {"id":1074,"itemSeq":1,"title":"泡沫轴放松后背（脊柱两侧·胸椎屈起滚动）","reason":"训练最开始的放松：用泡沫轴滚后背脊柱中间两侧的肌肉（脊柱在正中间，泡沫轴比别的方式更容易精准滚到两侧）；泡沫轴偏硬会疼，可以买稍软一点的；把胸椎屈起来去滚、尽量把痛点顶出来再滚。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":4187,"name":"Roll Lat Foam Rolling","name_zh":"背阔肌泡沫轴滚动","body_part_id":"4","equipment_id":"20","exercise_type":"weight_reps","image_name":"29491101-Roll-Lat-Foam-Rolling_Back_small.png","video_name":"29491201-Roll-Lat-Foam-Rolling_Back_.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"00:30","sourceTimeSec":30,"isRecommended":true},
            {"id":1075,"itemSeq":2,"title":"腋下放松（找到痛点后小幅活动）","reason":"放松腋下（太圆的那个位置），这里一般会比较痛；找到一个痛点后不要做大幅度，很多人只是前后左右乱滚，要在比较疼的那个点上做小幅度的活动；时间可以稍微延长一点；注意放松别太久——训练需要交感神经兴奋，放松太久反而进入不了训练状态。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":5685,"name":"Roll Ball Latissimus Dorsi","name_zh":"滚球背阔肌","body_part_id":"4","equipment_id":"21","exercise_type":"weight_reps","image_name":"44931101-Roll-Ball-Latissimus-Dorsi_Back_small.png","video_name":null,"sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"01:24","sourceTimeSec":84,"isRecommended":true},
            {"id":1076,"itemSeq":3,"title":"运动前热身激活（爬楼梯/滑步/高抬腿 4-7 分钟）","reason":"运动前的热身激活：走爬楼梯、爬5分钟，或者滑步、高抬腿等快速提高心率的方式，4~7分钟；目的是快速激活神经、心率上来、出汗（身体水分流失后整体状态会下降），把交感神经兴奋调动起来；人兴奋起来之后进入训练状态才是对的。","categoryKey":"warmup","categoryTitle":"热身","matched":false,"matchStatus":"unmatched","matchedExerciseId":null,"name":null,"name_zh":null,"body_part_id":null,"equipment_id":null,"exercise_type":null,"image_name":null,"video_name":null,"sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"02:45","sourceTimeSec":165,"isRecommended":true},
            {"id":1077,"itemSeq":4,"title":"跪姿胸椎旋转（灵活性训练）","reason":"热身之后的灵活性训练：跪姿把手放在耳朵上，做胸椎旋转10~20次；属于灵活性训练、不参与肌力，练的是脊柱的旋转能力、让身体有空间感；每次训练前带一两分钟；如果发现某个方向明显受限，就针对那个方向多补几组（博主本人向右旋转较受限）。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":47808,"name":"Kneeling Upper Back Rotation","name_zh":"跪姿上背部旋转","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"73141201-Kneeling-Upper-Back-Rotation-(female)_Back_GREEN.png","video_name":"73141201-Kneeling-Upper-Back-Rotation-(female)_Back_.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"03:42","sourceTimeSec":222,"isRecommended":true},
            {"id":1078,"itemSeq":5,"title":"龙门架肩内旋（肩胛稳定·前锯肌激活）","reason":"肌力激活：龙门架做内旋（弹力带也可以）。要把胸椎顶起来、吸满气，胸曲保持不变、不要去顶；不用刻意追求向前的幅度，要的是肩胛和胸廓的前锯肌对抗与肩胛稳定；这个动作里肩屈肩伸、在一个外旋位，内旋位对肩胛稳定的帮助非常大；把手腕扣起来、手肘不要塌；小臂力量不够的可以用弹力带代替。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":1667,"name":"Cable Seated Shoulder Internal Rotation","name_zh":"绳索坐姿肩内旋","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02161101-Cable-Seated-Shoulder-Internal-Rotation_Back_small.png","video_name":"02161201-Cable-Seated-Shoulder-Internal-Rotation_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"05:18","sourceTimeSec":318,"isRecommended":true},
            {"id":1079,"itemSeq":6,"title":"弹力带肩内旋（支撑位·更难版本）","reason":"更难的激活版本：把弹力带套在固定点上，用支撑位做内旋（因为是支撑位所以动作更简单，想更难就再往里加难度）；做的时候身体容易摆动，所以这个版本用弹力带比龙门架更稳。","categoryKey":"warmup","categoryTitle":"热身","matched":true,"matchStatus":"matched","matchedExerciseId":95,"name":"Seated Shoulder Internal Rotation","name_zh":"坐姿肩部内旋","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"02161101-Cable-Seated-Shoulder-Internal-Rotation_Back_small.png","video_name":"02161201-Cable-Seated-Shoulder-Internal-Rotation_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"10:21","sourceTimeSec":621,"isRecommended":true}
          ]
        },
        {
          "key": "training",
          "title": "背部动作",
          "itemCount": 6,
          "items": [
            {"id":1080,"itemSeq":7,"title":"对握高位下拉（内收激活·半热身半正式）","reason":"第一个动作，博主说它是「半热身半正式」的中间动作：目的是充分激活背阔肌的内收功能，所以选对握（越对握肘越往里收，内收越明显）；不做完全反手是因为反手对小臂要求偏高；可以把把手放在斜45度的位置；不要后仰；重量较轻（约20次），每次都要把背阔肌收到最紧，可以做0.5~1秒的停顿；判断标准是做完之后去站立体前屈时背阔肌充血。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":61,"name":"Cross-over Lateral Pulldown","name_zh":"交叉高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"01531101-Cable-Cross-over-Lateral-Pulldown_Back_small.png","video_name":"01531201-Cable-Cross-over-Lateral-Pulldown_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"11:42","sourceTimeSec":702,"isRecommended":true},
            {"id":1081,"itemSeq":8,"title":"杠铃划船（握距比肩宽·保持胸曲）","reason":"第一个正式动作、也是最难的动作：杠铃划船。握距推荐比肩宽（握太窄会趋向背阔肌内侧、握太宽容易变成三角肌后束，略宽一点更难且需要身体姿势控制）；脊柱位置要合理——不要整个人挺起来去做（那样趋向胸曲变直、丢掉背阔发力），先调整姿势、吸满一口气把胸椎后侧打开到相对合理的位置并维持住，肩胛后缩时不能顶胸椎、脊柱保持不变；先滑杠启动再发力；重量重到一定程度可以做髋伸加后伸（半程硬拉加划船一体），这样下背阔也发力，但要控制住别顶腰。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":5537,"name":"Barbell Pullover","name_zh":"杠铃划船","body_part_id":"4","equipment_id":"1","exercise_type":"weight_reps","image_name":"43391101-Barbell-Pullover_Back_small.png","video_name":"43391201-Barbell-Pullover_Back_.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"16:30","sourceTimeSec":990,"isRecommended":true},
            {"id":1082,"itemSeq":9,"title":"绳索单手下拉（滑轮位置调节）","reason":"把滑轮调低做绳索单手下拉：滑轮位置决定这个动作是划船还是下拉——调到很低接近平拉就变成划船，中间位置是划船与下拉的中间值，位置越高越趋向划船、越低越趋向下拉；偏后仰一点点时下背阔收得更紧，但需要更高的骨盆稳定能力且不能顶腰、要控制躯干；前倾则更趋向下拉。目的是让下背阔收得更紧，做的时候要把向心做充分、收到能收到的最紧，重量和收紧都要兼顾。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":4793,"name":"Cable One Arm Pulldown","name_zh":"绳索单臂下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"35631101-Cable-One-Arm-Pulldown_Back_small.png","video_name":"35631201-Cable-One-Arm-Pulldown_Back_.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"23:54","sourceTimeSec":1434,"isRecommended":true},
            {"id":1083,"itemSeq":10,"title":"半卧高位下拉（肩屈幅度更大·半握）","reason":"换一个肩屈幅度更大、离心角度更大的下拉：半卧位高位下拉；把手不是完全反手、而是介于两者之间（因为大多数人小臂旋后能力不够）；用半握（半握时大背会外旋、背阔肌容易松，收肘之后背部的延伸感特别好，外旋能力不够上背就练不好）；关键细节是肘要向下、向后滑，而不是单纯向后；手腕保持勾住的状态，放的时候要控制住（否则握力会崩），可以通过观察指关节判断有没有握紧。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":2030,"name":"Lever Front Pulldown","name_zh":"高位下拉","body_part_id":"4","equipment_id":"6","exercise_type":"weight_reps","image_name":"05791101-Lever-Front-Pulldown_Back_small.png","video_name":"05791201-Lever-Front-Pulldown_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"28:15","sourceTimeSec":1695,"isRecommended":true},
            {"id":1084,"itemSeq":11,"title":"宽握全握高位下拉（上下回旋）","reason":"为练背阔肌的「上回旋 + 下回旋」而选的高位下拉：握法用全握（宽握距），因为全握更能引导上回旋；肩屈幅度比前一个动作更大；下拉行程要小一点（握得宽还拉得多，肩承受不住）；要做上回旋就在颈前做重心前倾的上回旋，要做上下回旋就是下拉时后仰、向前时回正；注意下回旋的幅度不能靠脊柱伸来做，躯干要稳定、核心收住不要顶腰，肩膀压力也会小很多。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":3487,"name":"Cable Bar Lateral Pulldown","name_zh":"宽握高位下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"22471101-Cable-Bar-Lateral-Pulldown-(female)_Back_small.png","video_name":"22471201-Cable-Bar-Lateral-Pulldown-(female)_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"32:15","sourceTimeSec":1935,"isRecommended":true},
            {"id":1085,"itemSeq":12,"title":"颈后高位下拉（进阶）","reason":"进阶动作：颈后高位下拉。难在很容易做成脊柱伸（下拉时直接带后仰）；如果能控制住颈后下拉其实做也没问题；颈椎位置本来就容易处在不太好的状态，所以基本做法就是颈前的前倾、不后仰就够用了；想把上回旋练到就照前面那个（颈前前倾）的方式做。","categoryKey":"training","categoryTitle":"背部动作","matched":true,"matchStatus":"matched","matchedExerciseId":338,"name":"Wide Grip Rear Pulldown Behind Neck","name_zh":"宽距后颈下拉","body_part_id":"4","equipment_id":"3","exercise_type":"weight_reps","image_name":"13251101-Cable-Wide-Grip-Rear-Pulldown-Behind-Neck_Back_small.png","video_name":"13251201-Cable-Wide-Grip-Rear-Pulldown-Behind-Neck_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"35:39","sourceTimeSec":2139,"isRecommended":true}
          ]
        },
        {
          "key": "rear_delt",
          "title": "肩后束动作",
          "itemCount": 1,
          "items": [
            {"id":1086,"itemSeq":13,"title":"肩中后束训练（内旋位后束·俯身抬高）","reason":"背练完之后顺带练肩中后束（三角肌后束）：后束要在内旋位去做，但这个位置肩部压力巨大，所以要通过改变身体位置来减压——把身体抬高一点、再俯身一点点，起点位置变高后肌肉才能充分发力、上端激活更少；从肌肉角度可以再内旋一点去做，但压力也会更大。","categoryKey":"rear_delt","categoryTitle":"肩后束动作","matched":true,"matchStatus":"matched","matchedExerciseId":4178,"name":"Prone Single Arm Trap Raise","name_zh":"俯卧单臂三角肌后束提升","body_part_id":"4","equipment_id":"2","exercise_type":"weight_reps","image_name":"29401101-Prone-Single-Arm-Trap-Raise_Back_small.png","video_name":"29401201-Prone-Single-Arm-Trap-Raise_Back.mp4","sourceVideoId":"BV1zLkezEEnw","source_video_id":"BV1zLkezEEnw","platform":"bilibili","playUrl":null,"thumbnailUrl":"https://i1.hdslb.com/bfs/archive/ab97332249ba066ff004c77688bb1b57def480fd.jpg","durationSec":2667,"sourceTimeText":"36:48","sourceTimeSec":2208,"isRecommended":true}
          ]
        }
      ]
    }
  ],
};
