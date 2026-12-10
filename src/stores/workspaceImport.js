import { defineStore } from 'pinia'
import { ref } from 'vue'
import { importAccidents } from '@/services/backendApi.js'

export const useWorkspaceImportStore = defineStore('workspaceImport', () => {
  const loading = ref(false)
  const error = ref('')
  const result = ref(null)

  async function importFile(file) {
    loading.value = true
    error.value = ''
    try {
      if (!file) throw new Error('请选择要导入的数据文件。')
      const XLSX = await import('xlsx')
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
      const sheetName = workbook.SheetNames?.[0]
      if (!sheetName) throw new Error('数据文件中没有可读取的工作表。')
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' })
      if (rows.length === 0) throw new Error('数据文件中没有可导入的记录。')
      result.value = await importAccidents(rows, file.name || 'manual-import')
      return result.value
    } catch (cause) {
      error.value = cause?.message || '数据文件解析失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  return { loading, error, result, importFile }
})
