/**
 * 顶部搜索同时服务即时建议和完整结果页，本地、远程索引先显示，在线目录随后补充。
 * 只查询官方目录，播放交给官方会话授权；查询取消不影响已经播放或入队的歌曲。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { normalizeMusicProviders } from "#shared/musicSources"
import { mergeMusicSearch, searchIndexedMusic } from "../model/musicSearch.js"

/**
 * 管理唯一搜索会话，改词、输入法组合、关闭平台和卸载都会取消旧查询。
 * 后续页只追加当前关键词的结果，部分平台失败不会清空本地、远程或已显示的在线记录。
 * 只通过现有 IPC 查询目录，不把歌曲地址、账号或可写曲库传入搜索组件。
 */
export default function useMusicSearch({ api, query, library, composing }) {
  const keyword = query.trim().toLocaleLowerCase()
  const onlineEnabled = library?.settings.musicSources?.online !== false
  const providerKey = JSON.stringify(normalizeMusicProviders(library?.settings.musicProviders))
  const key = `${keyword}:${onlineEnabled}:${providerKey}`
  const [pagination, setPagination] = useState({ key: "", page: 1 })
  const [attempt, setAttempt] = useState(0)
  const [remote, setRemote] = useState({ key: "", tracks: [], errors: [], loading: false, hasMore: false })
  const latest = useRef(remote)
  latest.current = remote
  const activeRequest = useRef(null)
  const page = pagination.key === key ? pagination.page : 1
  const indexed = useMemo(
    () => searchIndexedMusic(library?.tracks || [], library?.settings, keyword),
    [library?.tracks, library?.settings, keyword],
  )

  useEffect(
    () =>
      api.onOnlineSearchProgress?.(value => {
        const request = activeRequest.current
        if (request && !request.cancelled && request.id === value.requestId) {
          setRemote({
            key: request.key,
            tracks: mergeMusicSearch(request.base, value.tracks),
            errors: value.errors || [],
            loading: true,
            hasMore: false,
          })
        }
      }),
    [api],
  )

  useEffect(() => {
    if (!keyword || composing || !onlineEnabled || !api.onlineSearch || !Object.values(JSON.parse(providerKey)).some(Boolean)) {
      return
    }
    const request = {
      id: crypto.randomUUID(),
      key,
      cancelled: false,
      base: page > 1 && latest.current.key === key ? latest.current.tracks : [],
    }
    activeRequest.current = request
    setRemote({ key, tracks: request.base, errors: [], loading: true, hasMore: false })
    request.timer = setTimeout(async () => {
      try {
        const result = await api.onlineSearch({
          keyword,
          provider: "all",
          page,
          requestId: request.id,
        })
        if (!request.cancelled && activeRequest.current === request) {
          setRemote({
            key,
            tracks: mergeMusicSearch(request.base, result.tracks),
            errors: result.errors,
            loading: false,
            hasMore: result.tracks.length >= 20 && page < 50,
          })
          activeRequest.current = null
        }
      } catch {
        if (!request.cancelled && activeRequest.current === request) {
          setRemote(value => ({
            ...value,
            key,
            loading: false,
            hasMore: false,
            errors: [{ message: "部分音乐来源暂时无法连接，已有结果仍可播放。" }],
          }))
          activeRequest.current = null
        }
      }
    }, 450)
    return () => {
      request.cancelled = true
      clearTimeout(request.timer)
      api.onlineSearchCancel?.(request.id).catch(() => {})
      if (activeRequest.current === request) {
        activeRequest.current = null
      }
    }
  }, [key, keyword, onlineEnabled, providerKey, page, composing, attempt, api])

  /**
   * 停止仍在等待的目录请求并保留已显示结果，不清空播放器或队列。
   * 新关键词和显式重试会创建新的会话，旧回调不能再写入当前结果。
   */
  const cancel = useCallback(() => {
    const request = activeRequest.current
    if (!request) {
      return
    }
    request.cancelled = true
    clearTimeout(request.timer)
    api.onlineSearchCancel?.(request.id).catch(() => {})
    activeRequest.current = null
    setRemote(value => ({ ...value, loading: false }))
  }, [api])

  /**
   * 只为当前关键词追加下一批目录，加载期间不重复翻页。
   */
  const more = useCallback(() => {
    if (latest.current.key === key && latest.current.hasMore && !latest.current.loading) {
      setPagination({ key, page: page + 1 })
    }
  }, [key, page])

  /**
   * 显式重试当前批次，保留之前页的结果并沿用相同来源开关。
   */
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  const active = !composing && onlineEnabled && remote.key === key
  const tracks = useMemo(
    () =>
      mergeMusicSearch(indexed, active ? remote.tracks : []).filter(track => library?.onlineAvailability?.[track.id] !== false),
    [indexed, active, remote.tracks, library?.onlineAvailability],
  )
  return {
    tracks,
    loading: active && remote.loading,
    errors: active ? remote.errors : [],
    hasMore: active && remote.hasMore,
    onlineEnabled,
    more,
    retry,
    cancel,
  }
}
