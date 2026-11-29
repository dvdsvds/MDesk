import { create } from 'zustand'
import type { CopySource } from '../../../preload/index.d'

export type CopyTargetKind = 'local' | 'drive' | 'github'

export interface CopyRequest {
  source: CopySource
  name: string
  target: CopyTargetKind
}

interface CopyState {
  request: CopyRequest | null
  open: (request: CopyRequest) => void
  close: () => void
}

/** 복사 모달을 여는 요청 */
export const useCopyStore = create<CopyState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null })
}))
