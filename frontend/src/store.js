import { reactive } from 'vue'

export const state = reactive({
  view: 'login',
  user: null,
  isAdmin: false,
})

// 教师布置预设：练习视图 onMounted 时消费并清空，跳过 setup 直接出题
export const pendingPreset = {
  staff: null,
  chord: null,
  scale: null,
  interval: null,
  recognize: null,
}

export function go(view, preset) {
  if (view in pendingPreset) {
    pendingPreset[view] = preset == null ? null : preset
  }
  state.view = view
}

export function resetSession() {
  state.user = null
  state.isAdmin = false
  state.view = 'login'
  pendingPreset.staff = null
  pendingPreset.chord = null
  pendingPreset.scale = null
  pendingPreset.interval = null
  pendingPreset.recognize = null
}
