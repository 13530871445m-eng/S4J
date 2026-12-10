export function loadRolePermissions(db, roleId) {
  return db.prepare(`
    SELECT permission_key
    FROM role_permissions
    WHERE role_id = ?
    ORDER BY permission_key
  `).all(String(roleId || '')).map((row) => row.permission_key)
}

export function hasPermission(user, permissionKey) {
  return Array.isArray(user?.permissions) && user.permissions.includes(String(permissionKey))
}

