import { Notify } from 'quasar'

function show(type, message) {
  Notify.create({ type, message: String(message || ''), position: 'top', timeout: 2600 })
}

export const notifyInfo = (message) => show('info', message)
export const notifySuccess = (message) => show('positive', message)
export const notifyWarning = (message) => show('warning', message)
export const notifyError = (message) => show('negative', message)
