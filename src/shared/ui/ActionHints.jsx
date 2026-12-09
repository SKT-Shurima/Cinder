/**
 * 为播放栏、曲库、窗口和在线资源等独立入口提供统一悬停提示。
 * 复用 aria-label 和 title，不要求业务增加字段；提示始终在窗口内显示，不被列表裁切。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

/**
 * 悬停或聚焦时显示主题提示，离开、点击、滚动和 Escape 时收起。
 * 暂时接管原生 title 以免出现两份提示，离开或卸载时恢复，不改写可访问名称。
 */
export default function ActionHints() {
  const active = useRef(null)
  const bubble = useRef(null)
  const [hint, setHint] = useState(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })
  useEffect(() => {
    /**
     * 恢复目标原有的提示并清除浮层，不更改动作状态或焦点。
     */
    const hide = () => {
      const current = active.current
      if (current?.title !== null && current?.title !== undefined) {
        current.element.setAttribute("title", current.title)
      }
      active.current = null
      setHint(null)
    }
    /**
     * 优先说明按钮动作，再读取其他控件已有说明，同一目标内移动不重建浮层。
     * 文字仅在本机渲染，不读取输入值，也不向外发送任何数据。
     */
    const show = event => {
      if (!(event.target instanceof Element)) {
        return
      }
      if (active.current?.element.contains(event.target)) {
        return
      }
      const element = event.target.closest("button[aria-label]") || event.target.closest("[title]")
      hide()
      if (!element) {
        return
      }
      const label = (element.getAttribute("aria-label") || element.getAttribute("title") || "").trim()
      if (!label) {
        return
      }
      const title = element.getAttribute("title")
      if (title !== null) {
        element.removeAttribute("title")
      }
      active.current = { element, title }
      setHint({ element, label: label.slice(0, 300) })
    }
    /**
     * 只在离开整个目标后收起，避免经过同一按钮的 SVG 与文字时闪烁。
     */
    const leave = event => {
      if (!(event.relatedTarget instanceof Node) || !active.current?.element.contains(event.relatedTarget)) {
        hide()
      }
    }
    /**
     * Escape 只收起文字提示，不消费事件，保留菜单和弹层的正常退出行为。
     */
    const keyboard = event => {
      if (event.key === "Escape") {
        hide()
      }
    }
    /**
     * 目标所在容器滚动时收起提示，避免浮层停留在旧坐标。
     * 歌词等其他区域的自动滚动不改变目标位置，不能打断正在阅读的按钮说明。
     */
    const scroll = event => {
      if (
        event.target === document ||
        (event.target instanceof Element && active.current && event.target.contains(active.current.element))
      ) {
        hide()
      }
    }
    document.addEventListener("pointerover", show, true)
    document.addEventListener("focusin", show, true)
    document.addEventListener("pointerout", leave, true)
    document.addEventListener("focusout", leave, true)
    document.addEventListener("pointerdown", hide, true)
    document.addEventListener("scroll", scroll, true)
    document.addEventListener("keydown", keyboard, true)
    window.addEventListener("resize", hide)
    window.addEventListener("blur", hide)
    return () => {
      hide()
      document.removeEventListener("pointerover", show, true)
      document.removeEventListener("focusin", show, true)
      document.removeEventListener("pointerout", leave, true)
      document.removeEventListener("focusout", leave, true)
      document.removeEventListener("pointerdown", hide, true)
      document.removeEventListener("scroll", scroll, true)
      document.removeEventListener("keydown", keyboard, true)
      window.removeEventListener("resize", hide)
      window.removeEventListener("blur", hide)
    }
  }, [])
  useLayoutEffect(() => {
    if (!hint || !bubble.current) {
      return
    }
    const target = hint.element.getBoundingClientRect()
    const box = bubble.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(innerWidth - box.width - 8, target.left + (target.width - box.width) / 2))
    const above = target.top - box.height - 8
    const top = Math.max(8, Math.min(innerHeight - box.height - 8, above >= 8 ? above : target.bottom + 8))
    setPosition({ left, top })
  }, [hint])
  return hint
    ? createPortal(
        <div ref={bubble} className="action-hint" role="tooltip" style={position}>
          {hint.label}
        </div>,
        document.body,
      )
    : null
}
