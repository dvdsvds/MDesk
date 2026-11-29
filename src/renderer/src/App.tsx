import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { MarkdownPreview, type MarkdownPreviewHandle } from './features/preview/MarkdownPreview'
import { Sidebar, type SidebarHandle } from './features/sidebar/Sidebar'
import { TooltipLayer } from './components/TooltipLayer'
import { tabLabel } from './utils/tabLabel'
import { ViewModeSwitch } from './components/ViewModeSwitch'
import type { ViewMode } from './stores/settingsStore'
import { SaveChangesDialog } from './components/SaveChangesDialog'
import { useTabClose } from './hooks/useTabClose'
import { EDITOR_MIN_WIDTH, SPLIT_GAP, SPLIT_RATIO } from './utils/splitLayout'
import { restoreOpenTabs, usePersistOpenTabs } from './hooks/useOpenTabsPersistence'
import { SearchPanel } from './components/SearchPanel'
import { SettingsPanel } from './features/settings/SettingsPanel'
import { ToastStack } from './components/ToastStack'
import { UpdateToast } from './components/UpdateToast'
import { ThemePickerDialog } from './components/ThemePickerDialog'
import { DiffView } from './components/DiffView'
import { HistoryDialog } from './components/HistoryDialog'
import { RecoveryDialog } from './components/RecoveryDialog'
import { ChangelogDialog } from './components/ChangelogDialog'
import type { ChangelogItem } from '../../preload/index.d'
import { TocPanel } from './components/TocPanel'
import { toggleTaskAtLine } from './utils/tasks'
import { WindowControls } from './components/TitleBar'
import { NoteTitleInput } from './components/NoteTitleInput'
import closeIcon from './icons/tb-close.svg?raw'
import { useAppliedTheme } from './stores/useAppliedTheme'
import { useAppliedFonts } from './stores/useAppliedFonts'
import { useAppliedZoom } from './stores/useAppliedZoom'
import { useWorkspaceStore } from './stores/workspaceStore'
import { useTabsStore } from './stores/tabsStore'
import { useSettingsStore } from './stores/settingsStore'
import { useToastStore } from './stores/toastStore'
import { flattenFilePaths, flattenNotes } from './utils/noteIndex'
import { findHeadingLine } from './utils/wikilink'
import { useCursorStore } from './stores/cursorStore'
import { TEMPLATE_DATE_FORMAT, applyTemplate, type NoteTemplate } from './utils/noteTemplate'
import { getCurrentView } from './editor/currentView'
import { extractToc } from './utils/toc'
import SidebarIcon from './icons/sidebar.svg?react'
import { readTextFile, fileKindOf, isMarkdownPath } from './utils/fileKind'
import { FileViewer } from './components/FileViewer'
import { EmptyState } from './components/EmptyState'
import { findNodeByPath } from './features/sidebar/TreeRow'
import { useWorkspaceEvents } from './hooks/useWorkspaceEvents'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { dirOf, fileNameOf, splitName, sepOf } from './utils/path'
import { useNotePropsStore } from './stores/notePropsStore'
import { TagBar } from './components/TagBar'
import { notifyDriveRenamed, notifyGithubChanged } from './utils/cloudEvents'

const DRIVE_COPY_RE = /[\\/]\.(drive|ghmd)[\\/]/
const GITHUB_COPY_RE = /[\\/]\.ghmd[\\/]/

const SIDEBAR_WIDTH = 280

const VIEW_TRANSITION = { duration: 0.22, ease: [0.4, 0, 0.2, 1] as const }

const AUTO_SAVE_DELAY = 1000

const TITLE_BTN =
  'flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-mute hover:text-text'

function resolveNotePath(filePath: string): string {
  const norm = (p: string): string => p.replace(/\\/g, '/')
  const note = flattenNotes(useWorkspaceStore.getState().tree).find(
    (n) => norm(n.path) === norm(filePath)
  )
  return note?.path ?? filePath
}

interface RecoverableItem {
  tmpPath: string
  targetPath: string
  tmpContent: string
  currentContent: string | null
}

interface DiffPopupState {
  oldContent: string
  newContent: string
  oldLabel: string
  newLabel: string
  onApply: () => void
  onRestore: () => void
}

function App(): React.JSX.Element {
  useAppliedTheme()
  const themeChosen = useSettingsStore((s) => s.themeChosen)
  const setThemeChosen = useSettingsStore((s) => s.setThemeChosen)
  useAppliedFonts()
  useAppliedZoom()
  useWorkspaceEvents()
  usePersistOpenTabs()

  const rootDir = useWorkspaceStore((s) => s.rootDir)
  const tree = useWorkspaceStore((s) => s.tree)
  const setTree = useWorkspaceStore((s) => s.setTree)
  const setRootDir = useWorkspaceStore((s) => s.setRootDir)
  const tabs = useTabsStore((s) => s.tabs)
  const activeTabId = useTabsStore((s) => s.activeTabId)
  const openFile = useTabsStore((s) => s.openFile)
  const setActiveTab = useTabsStore((s) => s.setActiveTab)
  const setContent = useTabsStore((s) => s.setContent)
  const markSaved = useTabsStore((s) => s.markSaved)
  const closeTab = useTabsStore((s) => s.closeTab)
  const renamePath = useTabsStore((s) => s.renamePath)
  const rewriteWikilinks = useTabsStore((s) => s.rewriteWikilinks)
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null
  const tagBarPath =
    activeTab?.kind === 'text' &&
    !activeTab.missing &&
    activeTab.filePath?.toLowerCase().endsWith('.md') &&
    !GITHUB_COPY_RE.test(activeTab.filePath)
      ? activeTab.filePath
      : null
  const isViewer = activeTab !== null && activeTab.kind !== 'text'
  const showPreview = !activeTab?.filePath || isMarkdownPath(activeTab.filePath)
  const viewMode = useSettingsStore((s) => s.viewMode)
  const setViewMode = useSettingsStore((s) => s.setViewMode)
  const splitMode = showPreview && viewMode === 'split'
  const previewOnly = showPreview && viewMode === 'preview'
  const showPreviewPane = showPreview && viewMode !== 'editor'
  const sidebarRef = useRef<SidebarHandle>(null)

  const splitRef = useRef<HTMLDivElement>(null)
  const [previewMinWidth, setPreviewMinWidth] = useState(0)
  const sidebarCollapsed = useSettingsStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useSettingsStore((s) => s.setSidebarCollapsed)
  const [splitEl, setSplitEl] = useState<HTMLDivElement | null>(null)
  const [boxW, setBoxW] = useState(0)
  const setSplitBox = useCallback((el: HTMLDivElement | null) => {
    splitRef.current = el
    setSplitEl(el)
    if (el) setBoxW(el.clientWidth)
  }, [])
  useLayoutEffect(() => {
    if (!splitEl) return
    const ro = new ResizeObserver(() => setBoxW(splitEl.clientWidth))
    ro.observe(splitEl)
    return () => ro.disconnect()
  }, [splitEl])
  const [animating, setAnimating] = useState(false)
  useEffect(() => {
    if (!animating) return
    const t = setTimeout(() => setAnimating(false), 320)
    return () => clearTimeout(t)
  }, [animating])
  const gapW = splitMode ? SPLIT_GAP : 0
  const editorW = previewOnly
    ? 0
    : splitMode
      ? Math.max(EDITOR_MIN_WIDTH, Math.min(SPLIT_RATIO * boxW, boxW - previewMinWidth - SPLIT_GAP))
      : boxW
  const previewW = previewOnly ? boxW : Math.max(0, boxW - editorW - gapW)
  const widthTransition = animating ? VIEW_TRANSITION : { duration: 0 }
  const [lastEditorW, setLastEditorW] = useState(0)
  if (editorW > 0 && editorW !== lastEditorW) setLastEditorW(editorW)
  const editorContentW = editorW > 0 ? editorW : lastEditorW
  const [restPreviewW, setRestPreviewW] = useState(0)
  if (!animating && previewW !== restPreviewW) setRestPreviewW(previewW)
  const previewContentW = animating ? Math.max(previewW, restPreviewW) : previewW

  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [diffPopup, setDiffPopup] = useState<DiffPopupState | null>(null)
  const [historyTarget, setHistoryTarget] = useState<{ filePath: string; content: string } | null>(
    null
  )
  const [recoveryItems, setRecoveryItems] = useState<RecoverableItem[] | null>(null)
  const [changelog, setChangelog] = useState<ChangelogItem[] | null>(null)
  const [tocOpen, setTocOpen] = useState(false)
  const [tocFocusToken, setTocFocusToken] = useState(0)
  const [selectedFolderPath, setSelectedFolderPath] = useState<string | null>(null)
  const pushToast = useToastStore((s) => s.push)
  useEffect(
    () =>
      window.api.drive.onUpload((e) => {
        if ((e.state === 'error' || e.state === 'conflict') && e.message) {
          pushToast({ kind: 'info', message: e.message })
        }
      }),
    [pushToast]
  )
  const editorRef = useRef<MarkdownEditorHandle>(null)
  const previewRef = useRef<MarkdownPreviewHandle>(null)
  const scrollSourceRef = useRef<'editor' | 'preview' | 'jump' | null>(null)
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 지정한 줄로 에디터와 미리보기를 함께 이동한다 */
  const jumpToLine = useCallback((line: number) => {
    scrollSourceRef.current = 'jump'
    editorRef.current?.scrollToLine(line)
    previewRef.current?.scrollToLine(line)
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current)
    jumpTimerRef.current = setTimeout(() => {
      scrollSourceRef.current = null
    }, 150)
  }, [])
  const handleEditorScrollRatio = useCallback((ratio: number) => {
    if (scrollSourceRef.current === 'preview' || scrollSourceRef.current === 'jump') return
    scrollSourceRef.current = 'editor'
    previewRef.current?.scrollToRatio(ratio)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollSourceRef.current = null
      })
    })
  }, [])
  const handlePreviewScrollRatio = useCallback((ratio: number) => {
    if (scrollSourceRef.current === 'editor' || scrollSourceRef.current === 'jump') return
    scrollSourceRef.current = 'preview'
    editorRef.current?.scrollToRatio(ratio)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollSourceRef.current = null
      })
    })
  }, [])
  const vimMode = useSettingsStore((s) => s.vimMode)

  const saveTab = useCallback(
    async (tabId: string): Promise<void> => {
      const tab = useTabsStore.getState().tabs.find((t) => t.id === tabId)
      if (!tab || !tab.dirty) return
      const result = await window.api.workspace.saveNote({
        filePath: tab.filePath,
        content: tab.content
      })
      if (result.filePath) {
        markSaved(tabId, result.filePath, tab.content)
      }
    },
    [markSaved]
  )

  /** 사이드바 화면을 바꾸기 전에 열린 파일을 저장하고 닫는다. 저장하지 못한 파일은 열어 둔다 */
  const closeTabsForViewChange = useCallback(async (): Promise<void> => {
    for (const tab of useTabsStore.getState().tabs) {
      if (tab.dirty && tab.filePath && !tab.missing) await saveTab(tab.id)
    }
    const left = useTabsStore.getState().tabs.filter((t) => t.dirty)
    for (const tab of useTabsStore.getState().tabs) if (!tab.dirty) closeTab(tab.id)
    if (left.length > 0)
      pushToast({ kind: 'info', message: '저장하지 못한 파일은 닫지 않았습니다.' })
  }, [saveTab, closeTab, pushToast])

  const saveActiveTab = useCallback((): void => {
    const id = useTabsStore.getState().activeTabId
    if (id) void saveTab(id)
  }, [saveTab])

  /** 자동 저장: 저장된 파일을 고치고 잠시(1초) 멈추면 저장한다. 고칠 때마다 다시 센다 */
  const autoSave = useSettingsStore((s) => s.autoSave)
  const autoSaveTabId = activeTab?.id
  const autoSaveTarget = activeTab?.dirty && activeTab.filePath && !activeTab.missing
  const autoSaveContent = activeTab?.content
  useEffect(() => {
    if (!autoSave || !autoSaveTarget || !autoSaveTabId) return
    const timer = setTimeout(() => void saveTab(autoSaveTabId), AUTO_SAVE_DELAY)
    return () => clearTimeout(timer)
  }, [autoSave, autoSaveTarget, autoSaveTabId, autoSaveContent, saveTab])

  const tabClose = useTabClose(saveTab)
  const { requestQuit } = tabClose

  useEffect(
    () =>
      window.api.window.onCloseRequested(() =>
        requestQuit(() => void window.api.window.confirmClose())
      ),
    [requestQuit]
  )

  useEffect(() => {
    void (async (): Promise<void> => {
      const dir = await window.api.workspace.getRootDir()
      setRootDir(dir)
      const initialTree = await window.api.workspace.getTree()
      setTree(initialTree)
      await useNotePropsStore.getState().load()

      await restoreOpenTabs(new Set(flattenFilePaths(initialTree)))

      const recoverable = await window.api.workspace.listRecoverable()
      if (recoverable.length > 0) setRecoveryItems(recoverable)
      const changelogToShow = await window.api.app.getChangelog()
      if (changelogToShow) setChangelog(changelogToShow)
    })()
  }, [setRootDir, setTree])

  const handleCursorChange = useCallback((pos: { line: number; col: number }): void => {
    useCursorStore.getState().setCursor(pos)
  }, [])

  const resolveNewNoteDir = useCallback(
    (explicitDir?: string): string => {
      if (explicitDir) return explicitDir
      if (selectedFolderPath) return selectedFolderPath
      const tabsState = useTabsStore.getState()
      const tab = tabsState.tabs.find((t) => t.id === tabsState.activeTabId)
      if (tab?.filePath) return dirOf(tab.filePath)
      return useWorkspaceStore.getState().rootDir ?? ''
    },
    [selectedFolderPath]
  )

  /** 보기 모드 버튼과 단축키가 같이 쓴다. 마크다운 노트가 아니면 미리보기가 없으니 바꾸지 않는다 */
  const changeViewMode = (next: ViewMode): void => {
    if (!(activeTab && activeTab.kind === 'text' && showPreview)) return
    setAnimating(true)
    setViewMode(next)
    if (next !== 'preview')
      requestAnimationFrame(() => requestAnimationFrame(() => editorRef.current?.focus()))
  }
  const shortcuts = useSettingsStore((s) => s.shortcuts)

  useGlobalShortcuts({
    settingsOpen,
    setViewMode: changeViewMode,
    sidebarCommand: (command) => {
      if (useSettingsStore.getState().sidebarCollapsed) setSidebarCollapsed(false)
      requestAnimationFrame(() => sidebarRef.current?.runCommand(command))
    },
    save: saveActiveTab,
    openSearch: () => setSearchOpen(true),
    newFile: () => {
      setSidebarCollapsed(false)
      sidebarRef.current?.startNewFile(resolveNewNoteDir())
    },
    toggleSettings: () => setSettingsOpen((v) => !v),
    closeSettings: () => setSettingsOpen(false),
    openOrFocusToc: () =>
      setTocOpen((wasOpen) => {
        if (wasOpen) setTocFocusToken((n) => n + 1)
        return true
      }),
    toggleSidebar: () => setSidebarCollapsed(!useSettingsStore.getState().sidebarCollapsed)
  })

  const handleOpenFile = useCallback(
    (filePath: string): void => {
      const root = useWorkspaceStore.getState().rootDir
      if (root && filePath.startsWith(root) && !DRIVE_COPY_RE.test(filePath)) {
        setSelectedFolderPath(dirOf(filePath))
      }
      const openExternally = (): void => {
        void window.api.workspace.openInDefaultApp(filePath).then((error) => {
          if (error) pushToast({ kind: 'info', message: '이 파일을 열 수 있는 앱이 없습니다.' })
        })
      }
      const kind = fileKindOf(filePath)
      if (kind === 'external') {
        openExternally()
        return
      }
      if (kind !== 'text') {
        openFile(filePath, '')
        return
      }
      if (useTabsStore.getState().tabs.some((t) => t.filePath === filePath)) {
        openFile(filePath, '')
        return
      }
      void readTextFile(filePath).then((result) => {
        if (result.ok) {
          openFile(filePath, result.content)
          return
        }
        pushToast({
          kind: 'info',
          message:
            result.reason === 'tooLarge'
              ? '20MB가 넘는 파일은 폴더에서 표시합니다.'
              : '텍스트로 열 수 없는 파일은 폴더에서 표시합니다.'
        })
        void window.api.workspace.reveal(filePath)
      })
    },
    [openFile, pushToast]
  )

  /** 템플릿을 지금 노트의 커서 위치에 넣는다 */
  const handleInsertTemplate = useCallback(
    (template: NoteTemplate): void => {
      const { tabs: allTabs, activeTabId: activeId } = useTabsStore.getState()
      const tab = allTabs.find((t) => t.id === activeId)
      const view = getCurrentView()
      if (!tab?.filePath || !isMarkdownPath(tab.filePath) || !view) {
        pushToast({ kind: 'info', message: '템플릿을 넣을 파일이 열려 있지 않습니다.' })
        return
      }
      const text = applyTemplate(template.content, {
        date: new Date(),
        title: splitName(fileNameOf(tab.filePath)).base,
        dateFormat: TEMPLATE_DATE_FORMAT
      })
      const pos = view.state.selection.main.head
      view.dispatch({
        changes: { from: pos, to: view.state.selection.main.to, insert: text },
        selection: { anchor: pos + text.length },
        scrollIntoView: true
      })
      view.focus()
    },
    [pushToast]
  )

  /** 템플릿 이름으로 새 노트를 만든다. 이름이 겹치면 '회의록 2'처럼 번호가 붙는다 */
  const handleCreateFromTemplate = useCallback(
    async (template: NoteTemplate): Promise<void> => {
      try {
        const created = await window.api.workspace.createNote(
          resolveNewNoteDir(),
          `${template.name}.md`
        )
        setTree(await window.api.workspace.getTree())
        const content = applyTemplate(template.content, {
          date: new Date(),
          title: splitName(fileNameOf(created)).base,
          dateFormat: TEMPLATE_DATE_FORMAT
        })
        await window.api.workspace.saveNote({ filePath: created, content })
        openFile(created, content)
      } catch {
        pushToast({ kind: 'info', message: '템플릿으로 파일을 만들지 못했습니다.' })
      }
    },
    [resolveNewNoteDir, openFile, pushToast, setTree]
  )

  const handleEditorChange = useCallback(
    (tabId: string, value: string): void => {
      setContent(tabId, value)
    },
    [setContent]
  )

  const getNoteIndex = useCallback(() => flattenNotes(useWorkspaceStore.getState().tree), [])

  const getAttachmentDir = useCallback((): string => {
    const tab = useTabsStore
      .getState()
      .tabs.find((t) => t.id === useTabsStore.getState().activeTabId)
    if (!tab) return useWorkspaceStore.getState().rootDir ?? ''
    if (tab.filePath) return dirOf(tab.filePath)
    return useWorkspaceStore.getState().rootDir ?? ''
  }, [])

  const handleEntryRenamed = useCallback(
    (oldPath: string, newPath: string): void => {
      renamePath(oldPath, newPath)
      const oldName = splitName(fileNameOf(oldPath))
      const newName = splitName(fileNameOf(newPath))
      if (oldName.ext.toLowerCase() === '.md' && newName.ext.toLowerCase() === '.md') {
        rewriteWikilinks(oldName.base, newName.base)
      }
      void useNotePropsStore.getState().load()
    },
    [renamePath, rewriteWikilinks]
  )

  /** Drive·GitHub 사본의 제목을 바꾸면 원격 파일 이름도 바꾼다 */
  const renameCloudCopy = useCallback(async (filePath: string, fileName: string) => {
    if (GITHUB_COPY_RE.test(filePath)) {
      const result = await window.api.github.renameCopy(filePath, fileName)
      if (!result.ok) throw new Error(result.error)
      notifyGithubChanged()
      return result.to
    }
    const result = await window.api.drive.renameCopy(filePath, fileName)
    if (!result.ok) throw new Error(result.error)
    notifyDriveRenamed(result.id, fileName)
    return result.to
  }, [])

  const handleEntryMoved = useCallback(
    (oldPath: string, newPath: string): void => {
      renamePath(oldPath, newPath)
      void useNotePropsStore.getState().load()
    },
    [renamePath]
  )

  const handleEntryDeleted = useCallback(
    (path: string): void => {
      const prefix = path + sepOf(path)
      const doomed = useTabsStore
        .getState()
        .tabs.filter((t) => t.filePath === path || t.filePath?.startsWith(prefix))
      for (const tab of doomed) closeTab(tab.id)
      void useNotePropsStore.getState().load()
    },
    [closeTab]
  )

  const handleOpenDiffFromToast = useCallback(
    (filePath: string, oldContent: string, newContent: string): void => {
      const tab = useTabsStore.getState().tabs.find((t) => t.filePath === filePath)
      if (tab) setActiveTab(tab.id)
      setDiffPopup({
        oldContent,
        newContent,
        oldLabel: '변경 전',
        newLabel: '외부에서 바뀐 내용',
        onApply: () => setDiffPopup(null),
        onRestore: () => {
          if (tab) setContent(tab.id, oldContent)
          setDiffPopup(null)
        }
      })
    },
    [setActiveTab, setContent]
  )

  const handleCompareChanges = useCallback(
    (filePath: string): void => {
      const tab = useTabsStore.getState().tabs.find((t) => t.filePath === filePath)
      if (!tab) return
      void window.api.workspace.readFile(filePath).then((raw) => {
        setDiffPopup({
          oldContent: raw,
          newContent: tab.content,
          oldLabel: '마지막 저장',
          newLabel: '지금 편집 중',
          onApply: () => setDiffPopup(null),
          onRestore: () => {
            setContent(tab.id, raw)
            setDiffPopup(null)
          }
        })
      })
    },
    [setContent]
  )

  const handleOpenBaseDiff = useCallback((): void => {
    const state = useTabsStore.getState()
    const tab = state.tabs.find((t) => t.id === state.activeTabId)
    if (!tab) return
    const base = tab.baseContent
    setDiffPopup({
      oldContent: base,
      newContent: tab.content,
      oldLabel: '탭을 열었을 때',
      newLabel: '지금 편집 중',
      onApply: () => setDiffPopup(null),
      onRestore: () => {
        setContent(tab.id, base)
        setDiffPopup(null)
      }
    })
  }, [setContent])

  const handleOpenHistory = useCallback((filePath: string): void => {
    const tab = useTabsStore.getState().tabs.find((t) => t.filePath === filePath)
    if (tab) {
      setHistoryTarget({ filePath, content: tab.content })
      return
    }
    void window.api.workspace.readFile(filePath).then((content) => {
      setHistoryTarget({ filePath, content })
    })
  }, [])

  const handleRestoreHistory = useCallback(
    (snapshot: string): void => {
      if (!historyTarget) return
      const { filePath, content } = historyTarget
      openFile(filePath, content)
      const tab = useTabsStore.getState().tabs.find((t) => t.filePath === filePath)
      if (tab) setContent(tab.id, snapshot)
      setHistoryTarget(null)
      pushToast({
        kind: 'info',
        message: '이전 버전으로 되돌렸습니다.'
      })
    },
    [historyTarget, openFile, setContent, pushToast]
  )
  const handleLinkClick = useCallback(
    (href: string): void => {
      let rel = href.split('#')[0].split('?')[0]
      try {
        rel = decodeURIComponent(rel)
      } catch {}
      if (!rel) return
      const base = getAttachmentDir()
      const sep = base.includes('\\') ? '\\' : '/'
      const lead = base.startsWith('/') ? '/' : ''
      const out: string[] = []
      for (const p of `${base}/${rel}`.split(/[\\/]/)) {
        if (p === '..') out.pop()
        else if (p !== '.' && p !== '') out.push(p)
      }
      handleOpenFile(lead + out.join(sep))
    },
    [getAttachmentDir, handleOpenFile]
  )

  const handleOpenAtLine = useCallback(
    (filePath: string, line: number): void => {
      const target = resolveNotePath(filePath)
      const jump = (): void => {
        setTimeout(() => jumpToLine(line), 80)
      }
      const existing = useTabsStore.getState().tabs.find((t) => t.filePath === target)
      if (existing) {
        setActiveTab(existing.id)
        jump()
        return
      }
      void window.api.workspace.readFile(target).then((content) => {
        openFile(target, content)
        jump()
      })
    },
    [setActiveTab, openFile, jumpToLine]
  )

  const handleWikilinkClick = useCallback(
    (title: string, heading: string | null): void => {
      const targetPath = title
        ? flattenNotes(useWorkspaceStore.getState().tree).find((n) => n.title === title)?.path
        : (useTabsStore.getState().tabs.find((t) => t.id === useTabsStore.getState().activeTabId)
            ?.filePath ?? undefined)
      if (!targetPath) {
        pushToast({ kind: 'info', message: `"${title}" 파일을 찾을 수 없습니다.` })
        return
      }
      if (!heading) {
        handleOpenFile(targetPath)
        return
      }
      const openTab = useTabsStore.getState().tabs.find((t) => t.filePath === targetPath)
      const loadContent = openTab
        ? Promise.resolve(openTab.content)
        : window.api.workspace.readFile(targetPath)
      void loadContent.then((content) => {
        const line = findHeadingLine(content, heading)
        if (line === null) {
          handleOpenFile(targetPath)
          pushToast({ kind: 'info', message: `'${heading}' 제목을 찾을 수 없습니다.` })
          return
        }
        handleOpenAtLine(targetPath, line)
      })
    },
    [handleOpenFile, handleOpenAtLine, pushToast]
  )

  const handleToggleTask = useCallback(
    (line: number): void => {
      const state = useTabsStore.getState()
      const tab = state.tabs.find((t) => t.id === state.activeTabId)
      if (!tab) return
      const next = toggleTaskAtLine(tab.content, line)
      if (next === null) return
      scrollSourceRef.current = 'jump'
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current)
      jumpTimerRef.current = setTimeout(() => {
        scrollSourceRef.current = null
      }, 400)
      setContent(tab.id, next)
    },
    [setContent]
  )

  const handleReplaceSource = useCallback(
    (next: string): void => {
      const state = useTabsStore.getState()
      const tab = state.tabs.find((t) => t.id === state.activeTabId)
      if (!tab) return
      setContent(tab.id, next)
    },
    [setContent]
  )

  const tocEntries = useMemo(() => extractToc(activeTab?.content ?? ''), [activeTab?.content])
  const handleTocJump = useCallback(
    (line: number) => {
      jumpToLine(line)
    },
    [jumpToLine]
  )
  const handleTocReturnFocus = useCallback(() => {
    editorRef.current?.focus()
  }, [])

  const dirtyFilePaths = useMemo(
    () => tabs.filter((t) => t.dirty && t.filePath).map((t) => t.filePath as string),
    [tabs]
  )

  useEffect(() => {
    if (
      selectedFolderPath &&
      selectedFolderPath !== rootDir &&
      !findNodeByPath(tree, selectedFolderPath)
    )
      setSelectedFolderPath(null)
  }, [tree, rootDir, selectedFolderPath])

  const editorTopBar = (
    <div
      className="titlebar-drag relative flex h-11 shrink-0 items-center border-b border-border px-2"
      onDoubleClick={() => void window.api.window.toggleMaximize()}
    >
      <button
        type="button"
        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        onDoubleClick={(e) => e.stopPropagation()}
        title={`사이드바 ${sidebarCollapsed ? '펼치기' : '접기'} (${shortcuts.toggleSidebar})`}
        aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
        className={`titlebar-no-drag shrink-0 ${TITLE_BTN}`}
      >
        <SidebarIcon />
      </button>
      {activeTab && activeTab.kind === 'text' && showPreview && (
        <div
          className="titlebar-no-drag absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <ViewModeSwitch
            value={viewMode}
            onChange={changeViewMode}
            shortcuts={{
              editor: shortcuts.viewEditor,
              split: shortcuts.viewSplit,
              preview: shortcuts.viewPreview
            }}
          />
        </div>
      )}
      <div
        className="titlebar-no-drag -mr-2 ml-auto self-stretch"
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <WindowControls />
      </div>
    </div>
  )

  const isCloudCopy = !!activeTab?.filePath && DRIVE_COPY_RE.test(activeTab.filePath)
  const noteHeader = activeTab ? (
    <>
      <div className="flex shrink-0 items-stretch border-b border-border">
        <div className="min-w-0 flex-1 px-4 py-1.5">
          <NoteTitleInput
            filePath={activeTab.filePath}
            label={tabLabel(activeTab)}
            readOnly={activeTab.missing}
            rename={isCloudCopy ? renameCloudCopy : undefined}
            onRenamed={isCloudCopy ? handleEntryMoved : handleEntryRenamed}
            onError={(message) => pushToast({ kind: 'info', message })}
          />
        </div>
        <button
          type="button"
          onClick={() => tabClose.requestClose(activeTab.id)}
          aria-label="파일 닫기"
          data-tip="파일 닫기"
          className="flex aspect-square shrink-0 items-center justify-center text-text-tertiary [box-shadow:inset_1px_0_0_var(--color-border)] hover:[box-shadow:none] transition-colors hover:bg-[#e81123] hover:text-white [&>svg]:h-3.5 [&>svg]:w-3.5"
          dangerouslySetInnerHTML={{ __html: closeIcon }}
        />
      </div>
      {tagBarPath && (
        <div className="flex h-10 shrink-0 items-center border-b border-border px-4">
          <TagBar filePath={tagBarPath} />
        </div>
      )}
    </>
  ) : null

  return (
    <div className="flex h-full flex-col bg-bg-soft text-text">
      <main className="flex min-h-0 flex-1">
        <div className={`flex shrink-0 ${sidebarCollapsed ? '' : 'border-r border-border'}`}>
          <motion.div
            className="relative shrink-0"
            initial={false}
            animate={{ width: sidebarCollapsed ? 0 : SIDEBAR_WIDTH }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
          >
            <div className="h-full overflow-hidden" inert={sidebarCollapsed}>
              <div className="h-full" style={{ width: SIDEBAR_WIDTH }}>
                <Sidebar
                  ref={sidebarRef}
                  tree={tree}
                  rootDir={rootDir}
                  activeFilePath={activeTab?.filePath ?? null}
                  onOpenFile={handleOpenFile}
                  onFileCreated={handleOpenFile}
                  onEntryRenamed={handleEntryRenamed}
                  onEntryMoved={handleEntryMoved}
                  onEntryDeleted={handleEntryDeleted}
                  onFocusEditor={() => requestAnimationFrame(() => editorRef.current?.focus())}
                  dirtyFilePaths={dirtyFilePaths}
                  onCompareChanges={handleCompareChanges}
                  onOpenHistory={handleOpenHistory}
                  onOpenAtLine={handleOpenAtLine}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onOpenSearch={() => setSearchOpen(true)}
                  onBeforeViewChange={closeTabsForViewChange}
                  selectedFolderPath={selectedFolderPath}
                  onSelectFolder={setSelectedFolderPath}
                  onInsertTemplate={handleInsertTemplate}
                  onCreateFromTemplate={(t) => void handleCreateFromTemplate(t)}
                  className="h-full"
                />
              </div>
            </div>
          </motion.div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col bg-bg">
          {editorTopBar}
          {activeTab?.kind !== 'text' && noteHeader}
          {activeTab && activeTab.kind !== 'text' && activeTab.filePath ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-clip">
              <FileViewer key={activeTab.id} filePath={activeTab.filePath} kind={activeTab.kind} />
            </div>
          ) : activeTab ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div ref={setSplitBox} className="relative flex min-h-0 flex-1">
                <motion.div
                  initial={false}
                  animate={{
                    width: previewOnly ? editorContentW || boxW : editorW,
                    minWidth: splitMode ? EDITOR_MIN_WIDTH : 0
                  }}
                  transition={widthTransition}
                  inert={previewOnly}
                  className="relative flex min-w-0 shrink-0 flex-col overflow-clip"
                >
                  <div className="flex min-h-0 w-full flex-1 flex-col">
                    {noteHeader}
                    <MarkdownEditor
                      ref={editorRef}
                      tabId={activeTab.id}
                      filePath={activeTab.filePath}
                      value={activeTab.content}
                      onChange={handleEditorChange}
                      getNoteIndex={getNoteIndex}
                      getAttachmentDir={getAttachmentDir}
                      vimMode={vimMode}
                      baseContent={activeTab.baseContent}
                      onOpenBaseDiff={handleOpenBaseDiff}
                      onSave={saveActiveTab}
                      onCursorChange={handleCursorChange}
                      onScrollRatio={handleEditorScrollRatio}
                      className="min-h-0 min-w-0 flex-1 overflow-auto"
                    />
                  </div>
                </motion.div>
                <AnimatePresence initial={false}>
                  {showPreviewPane && (
                    <motion.div
                      key="preview-card"
                      initial={{ width: 0 }}
                      animate={{ width: previewW }}
                      exit={{ width: 0, transition: VIEW_TRANSITION }}
                      transition={widthTransition}
                      className={`absolute inset-y-0 right-0 flex min-w-0 flex-col overflow-clip bg-bg ${previewOnly && !animating ? '' : 'border-l border-border'}`}
                    >
                      <div
                        className="flex min-h-0 flex-1 flex-col"
                        style={{
                          width: previewContentW || undefined,
                          minWidth: previewContentW || undefined
                        }}
                      >
                        <MarkdownPreview
                          ref={previewRef}
                          source={activeTab.content}
                          baseDir={getAttachmentDir()}
                          onScrollRatio={handlePreviewScrollRatio}
                          onWikilinkClick={handleWikilinkClick}
                          onToggleTask={handleToggleTask}
                          onLinkClick={handleLinkClick}
                          onReplaceSource={handleReplaceSource}
                          onMinWidthChange={setPreviewMinWidth}
                          className="min-h-0 flex-1 overflow-auto px-[var(--preview-pad)] pb-6 pt-7"
                          docKey={activeTab.id}
                          githubFile={
                            activeTab.filePath && GITHUB_COPY_RE.test(activeTab.filePath)
                              ? activeTab.filePath
                              : null
                          }
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-clip">
              <EmptyState />
            </div>
          )}
        </div>
      </main>
      <AnimatePresence>
        {searchOpen && (
          <SearchPanel
            key="search-panel"
            rootDir={rootDir}
            onOpenFile={handleOpenFile}
            onClose={() => setSearchOpen(false)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {settingsOpen && (
          <SettingsPanel key="settings-panel" onClose={() => setSettingsOpen(false)} />
        )}
      </AnimatePresence>
      <ToastStack onOpenDiff={handleOpenDiffFromToast} />
      <UpdateToast />
      <TooltipLayer />
      {diffPopup && (
        <DiffView
          oldContent={diffPopup.oldContent}
          newContent={diffPopup.newContent}
          oldLabel={diffPopup.oldLabel}
          newLabel={diffPopup.newLabel}
          onApply={diffPopup.onApply}
          onRestore={diffPopup.onRestore}
          onClose={() => setDiffPopup(null)}
        />
      )}
      {historyTarget && (
        <HistoryDialog
          filePath={historyTarget.filePath}
          currentContent={historyTarget.content}
          onRestore={handleRestoreHistory}
          onClose={() => setHistoryTarget(null)}
        />
      )}
      {recoveryItems && (
        <RecoveryDialog items={recoveryItems} onDone={() => setRecoveryItems(null)} />
      )}
      {changelog && <ChangelogDialog items={changelog} onClose={() => setChangelog(null)} />}
      {!themeChosen && <ThemePickerDialog onConfirm={() => setThemeChosen(true)} />}
      {tabClose.closeConfirm && (
        <SaveChangesDialog
          title={tabClose.closeConfirm.title}
          onSave={tabClose.confirmSave}
          onDiscard={tabClose.confirmDiscard}
          onCancel={tabClose.cancelClose}
        />
      )}
      {tocOpen && activeTab && !isViewer && (
        <TocPanel
          entries={tocEntries}
          onJump={handleTocJump}
          onClose={() => setTocOpen(false)}
          focusToken={tocFocusToken}
          onReturnFocus={handleTocReturnFocus}
        />
      )}
    </div>
  )
}

export default App
