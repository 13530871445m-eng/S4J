import { notifyWarning } from '@/services/notify.js'
import { useAccount } from '@/stores/account'

export function usePermission() {
  const account = useAccount()

  function ensurePermission(permissionKey, featureName) {
    if (account.hasPermission(permissionKey)) {
      return true
    }
    notifyWarning(`当前角色（${account.roleLabel}）无"${featureName}"权限`)
    return false
  }

  return { ensurePermission, account }
}
