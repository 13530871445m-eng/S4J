import { randomBytes } from 'node:crypto'

export const LOCAL_MODE_USERNAME = 'local-admin'

function localPassword() {
  return `Lm-${randomBytes(18).toString('base64url')}`
}

export async function ensureLocalModeAdmin({ users, db, now = () => new Date().toISOString() }) {
  if (!users.findAuthByUsername(LOCAL_MODE_USERNAME)) {
    try {
      return await users.createUser({
        username: LOCAL_MODE_USERNAME,
        displayName: '本地管理员',
        roleId: 'admin',
        password: localPassword(),
        mustChangePassword: false
      })
    } catch (error) {
      if (error?.code !== 'USERNAME_CONFLICT') throw error
    }
  }

  const auth = users.findAuthByUsername(LOCAL_MODE_USERNAME)
  if (!auth) throw new Error('本地管理员创建失败。')
  if (auth.roleId !== 'admin' || !auth.isActive) {
    users.updateUser(auth.id, { roleId: 'admin', isActive: true, displayName: '本地管理员' })
  }
  if (auth.mustChangePassword) {
    const timestamp = now()
    db.prepare('UPDATE users SET must_change_password = 0, password_changed_at = ?, updated_at = ? WHERE id = ?')
      .run(timestamp, timestamp, auth.id)
  }
  return users.findById(auth.id)
}
