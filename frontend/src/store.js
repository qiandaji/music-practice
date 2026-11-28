import { reactive } from 'vue'

export const state = reactive({
  view: 'login',
  user: null,
  isAdmin: false,
})

export function go(view) {
  state.view = view
}

export function resetSession() {
  state.user = null
  state.isAdmin = false
  state.view = 'login'
}
