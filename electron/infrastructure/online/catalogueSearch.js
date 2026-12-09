/**
 * 将官方歌曲目录作为可取消的元数据查询，搜索阶段不请求整批音频授权。
 * 保存的目录身份仅决定歌曲是否展示，真正播放始终交由官方会话授权服务核验。
 */
import { randomUUID } from "node:crypto"
import path from "node:path"
import { JsonRepository } from "../persistence/jsonRepository.js"

/**
 * 管理并行目录查询、已选择歌曲的稳定标识和进度通知，不接触账号或音频地址。
 * 单个平台失败保留其他来源；退出和改词只取消所属查询，不干扰播放器。
 */
export class CatalogueSearch {
  /**
   * 仅接收官方目录查询操作与必要通知，曲库和播放授权仍归各自服务拥有。
   */
  constructor({ dataDirectory, query, notify = () => {} }) {
    this.query = query
    this.notify = notify
    this.ids = new Set()
    this.savedIds = new Set()
    this.tasks = new Map()
    this.repository = dataDirectory ? new JsonRepository(path.join(dataDirectory, "catalogue-tracks.json")) : null
  }

  /**
   * 恢复已入队目录歌曲的稳定标识，不读取签名地址、第三方音源或 Python 环境。
   */
  async initialize() {
    const stored = await this.repository?.read()
    for (const id of Array.isArray(stored) ? stored : []) {
      if (typeof id === "string" && /^[a-f0-9]{24}$/.test(id)) {
        this.ids.add(id)
        this.savedIds.add(id)
      }
    }
  }

  /**
   * 判断歌曲是否来自按需授权的目录，避免把元数据可见性误当成已经取得播放权限。
   */
  has(id) {
    return this.ids.has(id)
  }

  /**
   * 导出目录可见性，尚未授权或暂时不可播放的歌曲仍可用于查看标签、收藏和稍后重试。
   * 此投影不参与媒体授权，不能用于直接取得音频资源。
   */
  availability() {
    return Object.fromEntries([...this.ids].map(id => [id, true]))
  }

  /**
   * 并行读取已启用平台的官方目录，完成一个平台便提交一批安全元数据。
   * 每源最多等待六秒；取消后丢弃迟到结果，不向任何第三方解析服务回退。
   */
  async search({ keyword, providers, page = 1, requestId = randomUUID(), onTracks = () => {} }) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId)) {
      throw new Error("搜索标识无效，请重新搜索。")
    }
    this.cancel(requestId)
    const controller = new AbortController()
    this.tasks.set(requestId, controller)
    const tracks = new Map()
    const errors = []
    try {
      await Promise.all(
        providers.map(async provider => {
          try {
            const found = await this.query(
              provider,
              keyword,
              page,
              AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
            )
            if (controller.signal.aborted) {
              return
            }
            for (const track of found) {
              this.ids.add(track.id)
              tracks.set(track.id, track)
            }
            onTracks([...tracks.values()])
            this.notify({ requestId, tracks: [...tracks.values()], errors: [...errors] })
          } catch {
            errors.push({ provider, message: `${provider === "qq" ? "QQ 音乐" : "网易云音乐"}目录暂时无法连接。` })
          }
        }),
      )
      if (controller.signal.aborted) {
        throw new Error("搜索已取消。")
      }
      if (!tracks.size && providers.length && errors.length === providers.length) {
        throw new Error(errors.map(item => item.message).join(" "))
      }
      return { tracks: [...tracks.values()], errors, page }
    } finally {
      if (this.tasks.get(requestId) === controller) {
        this.tasks.delete(requestId)
      }
    }
  }

  /**
   * 保存用户明确选择的目录标识，先合并选择集合再串行写入，防止并发入队相互覆盖。
   * 歌名等元数据由曲库保存，此文件只保存标识，不写账号、签名或音频地址。
   */
  async save(ids) {
    for (const id of ids) {
      if (this.ids.has(id)) {
        this.savedIds.add(id)
      }
    }
    await this.repository?.commit([...this.savedIds])
  }

  /**
   * 取消指定查询，媒体授权和正在播放的音频使用独立生命周期，不会被一并终止。
   */
  cancel(requestId) {
    this.tasks.get(requestId)?.abort()
  }

  /**
   * 账号、来源变化或应用退出时中止所有目录查询，防止旧会话结果继续回填。
   * 后续新查询仍可正常创建，不清除已经保存的歌曲身份。
   */
  close() {
    for (const controller of this.tasks.values()) {
      controller.abort()
    }
    this.tasks.clear()
  }
}
