import assert from "node:assert/strict"
import { test } from "node:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { CatalogueSearch } from "./catalogueSearch.js"
import { OnlineMusic } from "./onlineMusic.js"

/**
 * 建立隔离曲库与官方接口替身，不连接网络或读取个人账号。
 * 记录端点和请求头，分别验证目录展示、官方授权和音频传输边界。
 */
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cinder-catalogue-test-"))
  const calls = []
  const access = {
    allowed: true,
    cookie: "own-session=private-test",
    url: "https://m801.music.126.net/test.mp3?signature=temporary-secret",
  }
  const library = {
    dataDir: directory,
    coverDir: directory,
    state: {
      settings: { musicSources: { online: true }, musicProviders: { qq: true, netease: true } },
      onlineTracks: [],
      tracks: [],
    },
    /**
     * 保持曲库写入在内存，目录身份仓储独立写入测试临时目录。
     */
    async save() {},
    /**
     * 模拟真实快照过滤，尚未播放的目录元数据也必须能继续展示与入队。
     */
    snapshot() {
      return { tracks: this.state.onlineTracks.filter(track => this.onlineVisibility(track)) }
    },
    /**
     * 忽略桌面通知，测试直接核对实际状态与资源访问。
     */
    emit() {},
  }
  const online = new OnlineMusic(library, {
    authFor: async () => ({ cookie: access.cookie, signedIn: true }),
    /**
     * 只响应受信官方端点，任何未预期主机都使测试失败。
     * 授权开关模拟平台允许或拒绝，不通过任意外链替代拒绝结果。
     */
    fetcher: async (address, options) => {
      const url = new URL(address)
      calls.push({ url, options })
      if (url.hostname === "music.163.com") {
        assert.equal(options.headers.Cookie, access.cookie)
        if (url.pathname.includes("search/get/web")) {
          return Response.json({
            code: 200,
            result: {
              songs: [
                { id: 12345, name: "测试歌曲", artists: [{ name: "测试歌手" }], album: { name: "测试专辑" }, duration: 180000 },
              ],
            },
          })
        }
        if (url.pathname.includes("song/detail")) {
          return Response.json({ songs: [{ id: 12345, album: { picUrl: "https://p1.music.126.net/cover.jpg" } }] })
        }
        if (url.pathname.includes("song/enhance/player/url")) {
          return Response.json({ code: 200, data: [{ id: 12345, url: access.allowed ? access.url : null }] })
        }
      }
      if (url.hostname === "m801.music.126.net") {
        assert.equal(options.headers.Cookie, undefined)
        return new Response(new Uint8Array(100), {
          status: 206,
          headers: { "Content-Type": "audio/mpeg", "Content-Range": "bytes 0-99/1000" },
        })
      }
      throw new Error("Unexpected request host")
    },
  })
  await online.catalogue.initialize()
  t.after(async () => {
    online.close()
    await fs.rm(directory, { recursive: true, force: true })
  })
  return { online, library, directory, calls, access }
}

test("统一搜索只查询官方目录，展示结果不提前申请整批音频授权", async t => {
  const { online, library, calls, directory } = await fixture(t)
  const { tracks } = await online.search({ keyword: "测试", provider: "netease", requestId: "catalogue" })
  assert.equal(tracks.length, 1)
  assert.ok(calls.every(call => !call.url.pathname.includes("song/enhance/player/url")))
  assert.ok(calls.every(call => call.url.hostname === "music.163.com"))
  await online.add([tracks[0].id])
  assert.equal(library.snapshot().tracks.length, 1)
  assert.equal(library.onlineVisibility(tracks[0]), true)
  assert.ok(!JSON.stringify(library.state).includes("temporary-secret"))
  const stored = await fs.readFile(path.join(directory, "catalogue-tracks.json"), "utf8")
  assert.deepEqual(JSON.parse(stored), [tracks[0].id])
  assert.ok(!stored.includes("http"))
})

test("官方拒绝播放时目录仍可浏览，但不能读取音频或回退其他服务", async t => {
  const { online, access, calls } = await fixture(t)
  const { tracks } = await online.search({ keyword: "测试", provider: "netease" })
  access.allowed = false
  await assert.rejects(online.prepare(tracks[0].id), /无法播放|未提供|授权/)
  assert.equal(calls.filter(call => call.url.hostname !== "music.163.com").length, 0)
  assert.equal(online.library.onlineVisibility(tracks[0]), true)
})

test("仅在官方授权成功后读取音频，Range 保留且不向 CDN 发送账号", async t => {
  const { online, calls } = await fixture(t)
  const { tracks } = await online.search({ keyword: "测试", provider: "netease" })
  await online.prepare(tracks[0].id)
  const response = await online.media(tracks[0], new Request("cinder://audio/test", { headers: { Range: "bytes=100-199" } }))
  assert.equal(response.status, 206)
  assert.equal(calls.at(-1).options.headers.Range, "bytes=100-199")
  assert.equal(calls.at(-1).options.headers.Cookie, undefined)
  const authorization = calls.findIndex(call => call.url.pathname.includes("song/enhance/player/url"))
  const audio = calls.findIndex(call => call.url.hostname === "m801.music.126.net")
  assert.ok(authorization >= 0 && audio > authorization)
})

test("官方响应也必须通过域名校验，本机与任意代理地址不能成为音源", async t => {
  const { online, access, calls } = await fixture(t)
  const { tracks } = await online.search({ keyword: "测试", provider: "netease" })
  access.url = "http://127.0.0.1/private.mp3"
  await assert.rejects(online.prepare(tracks[0].id))
  assert.ok(calls.every(call => call.url.hostname === "music.163.com"))
})

test("切换账号后不能复用上一会话已获准的音频地址", async t => {
  const { online, access, calls } = await fixture(t)
  const { tracks } = await online.search({ keyword: "测试", provider: "netease" })
  await online.prepare(tracks[0].id)
  const audioCount = calls.filter(call => call.url.hostname === "m801.music.126.net").length
  access.cookie = "different-session=private-test"
  access.allowed = false
  await assert.rejects(online.prepare(tracks[0].id), /无法播放|授权/)
  assert.equal(calls.filter(call => call.url.hostname === "m801.music.126.net").length, audioCount)
  assert.equal(calls.at(-1).options.headers.Cookie, access.cookie)
})

test("QQ 明确返回授权拒绝时不尝试其他服务或音频路径", async t => {
  const { online } = await fixture(t)
  const hosts = []
  online.catalogue.query = async () => [
    online.normalize("qq", {
      songmid: "exactmid",
      songname: "受限歌曲",
      singer: [{ name: "测试歌手" }],
      interval: 180,
    }),
  ]
  online.fetcher = async (address, options) => {
    const url = new URL(address)
    hosts.push(url.hostname)
    assert.equal(url.hostname, "u.y.qq.com")
    assert.equal(options.headers.Cookie, "own-session=private-test")
    assert.equal(JSON.parse(url.searchParams.get("data")).req_0.module, "vkey.GetVkeyServer")
    return Response.json({ code: 0, req_0: { code: 104003, data: {} } })
  }
  const { tracks } = await online.search({ keyword: "测试", provider: "qq" })
  await assert.rejects(online.prepare(tracks[0].id), /无法播放|授权/)
  assert.deepEqual(hosts, ["u.y.qq.com"])
})

test("平台关闭时在查询目录前拒绝，不能使用旧记录绕过来源开关", async t => {
  const { online, library, calls } = await fixture(t)
  library.state.settings.musicProviders.netease = false
  await assert.rejects(online.search({ keyword: "测试", provider: "netease" }), /启用/)
  assert.equal(calls.length, 0)
})

test("取消后的目录迟到响应不能进入索引或进度通知", async () => {
  let finish
  const received = []
  const service = new CatalogueSearch({
    query: () =>
      new Promise(resolve => {
        finish = resolve
      }),
    notify: value => received.push(value),
  })
  const task = service.search({ keyword: "测试", providers: ["netease"], requestId: "cancel" })
  service.cancel("cancel")
  finish([{ id: "a".repeat(24), kind: "online", provider: "netease", remoteId: "123", title: "迟到歌曲" }])
  await assert.rejects(task, /取消/)
  assert.equal(service.ids.size, 0)
  assert.equal(received.length, 0)
  service.close()
})

test("一个官方目录失败不会清空其他平台的结果", async () => {
  const service = new CatalogueSearch({
    query: async provider => {
      if (provider === "qq") {
        throw new Error("Unavailable")
      }
      return [{ id: "b".repeat(24), kind: "online", provider: "netease", remoteId: "123", title: "已找到歌曲" }]
    },
  })
  const result = await service.search({ keyword: "测试", providers: ["qq", "netease"] })
  assert.equal(result.tracks.length, 1)
  assert.equal(result.errors[0].provider, "qq")
  service.close()
})

test("并发入队保留全部稳定身份，重启后目录可见性能够恢复", async t => {
  const { online, directory } = await fixture(t)
  const ids = ["c".repeat(24), "d".repeat(24)]
  ids.forEach(id => online.catalogue.ids.add(id))
  await Promise.all(ids.map(id => online.catalogue.save([id])))
  const restored = new CatalogueSearch({ dataDirectory: directory, query: async () => [] })
  await restored.initialize()
  assert.ok(ids.every(id => restored.has(id)))
  restored.close()
})
