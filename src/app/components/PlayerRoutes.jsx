import React from "react"
import { LoaderCircle, Search } from "lucide-react"
import MusicHome from "@/features/library/components/MusicHome.jsx"
import ThemeMusicPage from "@/features/library/components/ThemeMusicPage.jsx"
import ArtistLibrary from "@/features/library/components/ArtistLibrary.jsx"
import LibraryCollection from "@/features/library/components/LibraryCollection.jsx"
import ArtistTracksStatus from "@/features/library/components/ArtistTracksStatus.jsx"
import RemoteLibrary from "@/features/remote/components/RemoteLibrary.jsx"
import SettingsPage from "@/features/settings/components/SettingsPage.jsx"
import Cover from "@/shared/ui/CoverArt.jsx"

/**
 * 按导航状态装配音乐、主题、账号和设置页面，不管理音频或保存业务状态。
 * 详情展开时保留原页面并暂停交互，用户返回后继续沿用筛选和滚动位置。
 * 全部音乐与搜索共用歌曲表格，顶部统一搜索负责各来源的查询、取消和后续批次。
 */
export default function PlayerRoutes({
  api,
  library,
  navigation,
  catalog,
  player,
  artwork,
  userPlaylists,
  settings,
  actions,
  detailOpen,
  busy,
  refresh,
  report,
}) {
  const {
    page,
    selectedId,
    query,
    sort,
    onlyMissing,
    mainContent,
    remoteAddRequested,
    settingsTab,
    artistLayoutSeed,
    navigate,
    openMusicLibrary,
    openRemoteLibrary,
    configureOnlineLibrary,
    shuffleArtists,
    selectSettingsTab,
    setOnlyMissing,
    setSort,
    setLoginProvider,
  } = navigation
  const {
    visibleLibrary,
    sourceModes,
    popularArtists,
    selectedArtist,
    selected,
    pageTitle,
    pageSummary,
    viewTracks,
    favorites,
    musicSearch,
    isSongPage,
  } = catalog
  const { currentId, playing, preparingId, sound, playDiscovered, appendQueue, toggle, setMode, previewSound, commitSound } =
    player
  const { openCover } = artwork
  const { updateSettings, previewAppearance } = settings
  const { action, favorite, addLocalMusic, scanLocalMusic, openArtist } = actions
  return (
    <main
      ref={mainContent}
      className={`main-content ${isSongPage ? "song-page" : ""} ${["themes", "theme"].includes(page) ? "theme-page" : ""}`}
      inert={detailOpen}
      aria-hidden={detailOpen}
    >
      {page === "home" && (
        <MusicHome
          api={api}
          library={visibleLibrary}
          sourceModes={sourceModes}
          onSearch={openMusicLibrary}
          currentId={currentId}
          playing={playing}
          busy={busy}
          onPlay={playDiscovered}
          onToggle={toggle}
          onNavigate={navigate}
          onAddLocal={addLocalMusic}
          onAddRemote={openRemoteLibrary}
          onScan={scanLocalMusic}
          onCreatePlaylist={userPlaylists.open}
          Cover={Cover}
        />
      )}
      {["themes", "theme"].includes(page) && (
        <ThemeMusicPage
          key={`${page}:${selectedId}`}
          api={api}
          id={page === "theme" ? selectedId : null}
          library={library}
          onOpen={id => navigate("theme", id)}
          onBack={() => navigate("themes")}
          onConfigure={configureOnlineLibrary}
          onPlay={playDiscovered}
          onShuffle={ids => {
            setMode("shuffle")
            playDiscovered(ids[Math.floor(Math.random() * ids.length)], ids)
          }}
          table={{
            currentId,
            playing,
            preparingId,
            favorites,
            onFavorite: favorite,
            onPlaylist: userPlaylists.open,
            onCover: openCover,
            onReveal: id => action(() => api.reveal(id)),
            onQueue: appendQueue,
          }}
        />
      )}

      {page === "artists" && (
        <ArtistLibrary
          catalog={popularArtists}
          seed={artistLayoutSeed}
          onShuffle={shuffleArtists}
          onOpen={openArtist}
          onConfigure={configureOnlineLibrary}
        />
      )}
      {isSongPage && (
        <LibraryCollection
          page={page}
          title={pageTitle}
          summary={pageSummary}
          collection={page === "artist" ? selectedArtist : selected}
          tracks={viewTracks}
          filters={{ missing: onlyMissing, sort }}
          onFilter={(field, value) => ({ missing: setOnlyMissing, sort: setSort })[field](value)}
          onArtists={() => navigate("artists")}
          onPlay={playDiscovered}
          onShuffle={ids => {
            setMode("shuffle")
            playDiscovered(ids[Math.floor(Math.random() * ids.length)], ids)
          }}
          onCoverChange={() => action(() => api.chooseCover("playlist", selected.id))}
          onManagePlaylist={userPlaylists.edit}
          table={{
            currentId,
            playing,
            preparingId,
            favorites,
            onFavorite: favorite,
            onPlaylist: userPlaylists.open,
            onCover: openCover,
            onReveal: id => action(() => api.reveal(id)),
            onQueue: appendQueue,
            onRemoveFromPlaylist:
              page === "playlist" && selected?.kind === "user" ? id => userPlaylists.removeTrack(selected.id, id) : undefined,
            resetKey: `${page}:${selectedId}:${query}:${onlyMissing}:${sort}`,
          }}
          contentState={
            page === "artist" &&
            (popularArtists.loading ||
              popularArtists.error ||
              popularArtists.detail.loading ||
              popularArtists.detail.error ||
              !popularArtists.detail.tracks.length) ? (
              <ArtistTracksStatus
                loading={popularArtists.loading || popularArtists.detail.loading}
                error={popularArtists.error || popularArtists.detail.error}
                onRetry={popularArtists.retry}
                onConfigure={configureOnlineLibrary}
              />
            ) : null
          }
          searchStatus={
            ["songs", "search"].includes(page) && (
              <div className="unified-search-status" role="status">
                <span className="unified-search-message">
                  {page === "search" && musicSearch.loading ? <LoaderCircle className="spin" size={14} /> : <Search size={14} />}
                  {page === "search"
                    ? `全部来源 · ${musicSearch.tracks.length} 首匹配`
                    : "在顶部搜索歌曲、歌手或专辑，一起查找所有来源"}
                  {page === "search" && musicSearch.loading && <small>正在补充结果…</small>}
                  {page === "search" && musicSearch.errors.length > 0 && <small>部分来源暂不可用，已有结果仍可播放</small>}
                </span>
                <div className="unified-search-actions">
                  {page === "search" && musicSearch.loading && (
                    <button className="text-button" onClick={musicSearch.cancel}>
                      停止搜索
                    </button>
                  )}
                  {page === "search" && !musicSearch.loading && musicSearch.errors.length > 0 && (
                    <button className="text-button" onClick={musicSearch.retry}>
                      重试
                    </button>
                  )}
                  {page === "search" && !musicSearch.loading && musicSearch.hasMore && (
                    <button className="text-button" onClick={musicSearch.more}>
                      加载更多
                    </button>
                  )}
                  <button className="text-button" onClick={configureOnlineLibrary}>
                    音乐来源
                  </button>
                </div>
              </div>
            )
          }
        />
      )}

      {page === "remote" && (
        <div className="settings-content remote-page">
          <span className="eyebrow">YOUR MUSIC, ANYWHERE</span>
          <h1>远程音乐库</h1>
          <p className="remote-page-intro">连接后，远程歌曲会出现在“全部音乐”中。</p>
          <RemoteLibrary
            api={api}
            sources={library.remoteSources}
            busy={busy}
            onChanged={refresh}
            onError={report}
            initiallyOpen={remoteAddRequested || !library.remoteSources?.length}
          />
        </div>
      )}

      {page === "settings" && (
        <SettingsPage
          api={api}
          library={library}
          tab={settingsTab}
          onTab={selectSettingsTab}
          busy={busy}
          sound={sound}
          actions={{
            update: updateSettings,
            preview: previewAppearance,
            online: openMusicLibrary,
            login: setLoginProvider,
            task: action,
            refresh,
            report,
            missing: () => {
              navigate("songs")
              setOnlyMissing(true)
            },
            soundPreview: previewSound,
            soundCommit: commitSound,
          }}
        />
      )}
    </main>
  )
}
