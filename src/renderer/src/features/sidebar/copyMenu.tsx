import type { ContextMenuItem } from '../../components/ContextMenu'
import type { CopySource } from '../../../../preload/index.d'
import { GithubMark } from '../../components/GithubMark'
import { useCopyStore } from '../../stores/copyStore'
import { ComputerIcon, DriveIcon } from './SidebarViewMenu'
import CopyIcon from '../../icons/tb-copy.svg?react'

/** 파일 메뉴의 '복사 >' 항목: 고른 저장 위치의 복사 창을 연다 */
export function copyMenuItem(source: CopySource, name: string): ContextMenuItem {
  const open = (target: 'local' | 'drive' | 'github') => () =>
    useCopyStore.getState().open({ source, name, target })
  return {
    label: '복사',
    icon: <CopyIcon width={16} height={16} />,
    onClick: () => {},
    submenu: [
      { label: '내 컴퓨터', icon: <ComputerIcon />, onClick: open('local') },
      { label: 'Google Drive', icon: <DriveIcon />, onClick: open('drive') },
      { label: 'GitHub', icon: <GithubMark size={14} />, onClick: open('github') }
    ]
  }
}
