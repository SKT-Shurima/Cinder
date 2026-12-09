import test from "node:test"
import assert from "node:assert/strict"
import { mergeMusicSearch, searchIndexedMusic } from "./musicSearch.js"

test("统一索引搜索按多个词匹配，歌手与歌名的输入顺序不影响本地和远程结果", () => {
  const tracks = [
    { id: "local", title: "蓝莲花", artist: "许巍", filename: "live.flac" },
    { id: "remote", title: "蓝莲花", artist: "许巍", sourceId: "server" },
    { id: "other", title: "故乡", artist: "许巍" },
  ]
  assert.deepEqual(
    searchIndexedMusic(tracks, {}, "许巍  蓝莲花").map(track => track.id),
    ["local", "remote"],
  )
  assert.deepEqual(
    searchIndexedMusic(tracks, { musicSources: { remote: false } }, "蓝莲花 许巍").map(track => track.id),
    ["local"],
  )
  assert.equal(searchIndexedMusic(tracks, {}, "   ").length, 0)
})

test("同平台同曲的已保存记录与新发现结果只展示一条，同时保留其他平台和本地录音", () => {
  const local = { id: "local", title: "蓝莲花" }
  const saved = { id: "official", kind: "online", provider: "qq", remoteId: "123", title: "蓝莲花" }
  const fresh = { ...saved, id: "catalogue", codec: "在线音频" }
  const otherPlatform = { ...saved, id: "netease", provider: "netease" }
  assert.deepEqual(
    mergeMusicSearch([local, saved], [fresh, otherPlatform]).map(track => track.id),
    ["local", "catalogue", "netease"],
  )
  assert.equal(saved.id, "official")
})
