// 契约 §6 全部端点封装：fetch + credentials，错误统一抛出 {error:{code,message}} 中的 message
let onUserUnauthorized = null
let onAdminUnauthorized = null

export function setUnauthorizedHandlers({ user, admin }) {
  onUserUnauthorized = user
  onAdminUnauthorized = admin
}

async function request(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} }
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(path, opts)
  let data = null
  try {
    data = await res.json()
  } catch (e) {
    data = null
  }
  if (!res.ok) {
    const code = data && data.error && data.error.code ? data.error.code : 'REQUEST_FAILED'
    const message = data && data.error && data.error.message ? data.error.message : '请求失败，请稍后重试'
    if (res.status === 401) {
      if (path.startsWith('/api/admin/')) {
        if (path !== '/api/admin/login' && onAdminUnauthorized) onAdminUnauthorized()
      } else if (path !== '/api/auth/login' && path !== '/api/auth/register' && onUserUnauthorized) {
        onUserUnauthorized()
      }
    }
    const err = new Error(message)
    err.code = code
    throw err
  }
  return data
}

export const api = {
  health: () => request('/api/health'),
  register: (username, password, inviteCode) =>
    request('/api/auth/register', { method: 'POST', body: { username, password, inviteCode } }),
  login: (username, password) =>
    request('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  changePassword: (oldPassword, newPassword) =>
    request('/api/auth/password', { method: 'POST', body: { oldPassword, newPassword } }),
  getSsoStatus: () => request('/api/auth/sso-status'),

  adminLogin: (password) => request('/api/admin/login', { method: 'POST', body: { password } }),
  adminLogout: () => request('/api/admin/logout', { method: 'POST' }),
  adminChangePassword: (oldPassword, newPassword) =>
    request('/api/admin/password', { method: 'POST', body: { oldPassword, newPassword } }),
  adminInviteCodes: () => request('/api/admin/invite-codes'),
  adminCreateInviteCode: (maxUses, expiresAt, kind) =>
    request('/api/admin/invite-codes', { method: 'POST', body: { maxUses, expiresAt, kind: kind || 'student' } }),
  adminDeleteInviteCode: (id) => request('/api/admin/invite-codes/' + id, { method: 'DELETE' }),
  adminGetTeachers: () => request('/api/admin/teachers'),
  adminUpdateTeacher: (teacherId, { expiresAt, inviteQuota }) =>
    request('/api/admin/teachers/' + teacherId, { method: 'PUT', body: { expiresAt, inviteQuota } }),
  adminStats: () => request('/api/admin/stats'),
  adminUserExercises: (userId) => request('/api/admin/stats/' + userId),
  adminDeleteUser: (id) => request('/api/admin/users/' + id, { method: 'DELETE' }),
  adminClearUserExercises: (id) => request('/api/admin/users/' + id + '/exercises', { method: 'DELETE' }),
  adminClearAllStats: () => request('/api/admin/stats', { method: 'DELETE' }),
  adminDeleteBankQuestion: (id) => request('/api/admin/bank-questions/' + id, { method: 'DELETE' }),
  adminGetSsoSettings: () => request('/api/admin/settings/sso'),
  adminSaveSsoSettings: (settings) =>
    request('/api/admin/settings/sso', { method: 'PUT', body: settings }),
  adminTestSsoConnection: (payload) =>
    request('/api/admin/settings/sso/test', { method: 'POST', body: payload }),

  teacherGetCodes: () => request('/api/teacher/invite-codes'),
  teacherCreateCode: (maxUses, expiresAt) =>
    request('/api/teacher/invite-codes', { method: 'POST', body: { maxUses, expiresAt } }),
  teacherDeleteCode: (id) => request('/api/teacher/invite-codes/' + id, { method: 'DELETE' }),
  teacherGetStudents: () => request('/api/teacher/students'),
  teacherGetStudent: (studentId) => request('/api/teacher/students/' + studentId),
  teacherGetAssignments: (studentId) =>
    request('/api/teacher/assignments' + (studentId ? '?studentId=' + encodeURIComponent(studentId) : '')),
  teacherPutAssignments: (body) =>
    request('/api/teacher/assignments', { method: 'PUT', body }),
  teacherGetBankQuestions: () => request('/api/teacher/bank-questions'),
  teacherCreateBankQuestion: (mode, input) =>
    request('/api/teacher/bank-questions', { method: 'POST', body: { mode, input } }),
  teacherDeleteBankQuestion: (id) => request('/api/teacher/bank-questions/' + id, { method: 'DELETE' }),

  myGetAssignments: () => request('/api/my/assignments'),
  parseBankQuestionsXml: (xml) =>
    request('/api/teacher/bank-questions/parse-xml', { method: 'POST', body: { xml } }),
  createRecognizeExercise: (settings) =>
    request('/api/exercises', { method: 'POST', body: { mode: 'recognize', settings } }),
  createExercise: (mode, settings) =>
    request('/api/exercises', { method: 'POST', body: { mode, settings } }),
  completeExercise: (token, answers, durationMs) =>
    request('/api/exercises/complete', { method: 'POST', body: { token, answers, durationMs } }),
  getWrongAnswers: (mode) =>
    request('/api/wrong-answers' + (mode ? '?mode=' + encodeURIComponent(mode) : '')),
  redoExercise: (ids) =>
    request('/api/exercises/redo', { method: 'POST', body: { ids } }),
  teacherGetWrongAnswers: ({ studentId, mode } = {}) => {
    const qs = []
    if (studentId != null) qs.push('studentId=' + encodeURIComponent(studentId))
    if (mode) qs.push('mode=' + encodeURIComponent(mode))
    return request('/api/teacher/wrong-answers' + (qs.length ? '?' + qs.join('&') : ''))
  },
  teacherDeleteWrongAnswer: (id) =>
    request('/api/teacher/wrong-answers/' + id, { method: 'DELETE' }),
}
