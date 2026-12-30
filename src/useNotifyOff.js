// 이 기기의 알림을 모두 껐는지 (설정에서 바꾸면 바로 따라온다)
import { useSyncExternalStore } from 'react'
import { notifyOff, onNotifyOff, pushLeft } from './platform.js'

export const useNotifyOff = () => useSyncExternalStore(onNotifyOff, notifyOff)
export const usePushLeft = () => useSyncExternalStore(onNotifyOff, pushLeft)
