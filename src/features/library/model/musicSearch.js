/**
 * 统一搜索的索引匹配与结果合并规则，只处理歌曲快照，不修改曲库或播放状态。
 * 同名录音保留各自来源；同平台的同一歌曲在目录补充后只展示一条最新记录。
 */
import { isTrackEnabled } from "./libraryVisibility.js"

/**
 * 按所有关键词匹配歌名、歌手、专辑和文件名，词序不影响命中。
 * 来源关闭时立即排除其索引，空白输入不返回整份曲库。
 */
export function searchIndexedMusic(tracks, settings, query) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) {
    return []
  }
  return tracks.filter(track => {
    if (!isTrackEnabled(track, settings)) {
      return false
    }
    const text = `${track.title} ${track.artist} ${track.album} ${track.filename}`.toLocaleLowerCase()
    return terms.every(term => text.includes(term))
  })
}

/**
 * 合并已保存歌曲与新发现结果，保留原来的展示顺序并更新同一身份的元数据。
 * 平台标识与歌曲标识共同去重，不按歌名合并本地文件、不同录音或其他平台的版本。
 */
export function mergeMusicSearch(...groups) {
  const songs = new Map()
  for (const track of groups.flat()) {
    const identity = track.kind === "online" && track.remoteId ? `online:${track.provider}:${track.remoteId}` : track.id
    songs.set(identity, track)
  }
  return [...songs.values()]
}
