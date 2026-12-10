import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  fetchAiConfig,
  updateAiConfig,
  fetchProviderProfiles,
  createProviderProfile,
  updateProviderProfile,
  deleteProviderProfile,
  testProviderProfile
} from '@/services/backendApi.js'

export const useAiSettingsStore = defineStore('aiSettings', () => {
  const config = ref(null)
  const profiles = ref([])
  const loading = ref(false)
  const error = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      config.value = await fetchAiConfig()
      return config.value
    } catch (cause) {
      error.value = cause?.message || '加载 AI 配置失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function save(payload) {
    loading.value = true
    error.value = ''
    try {
      config.value = await updateAiConfig(payload)
      return config.value
    } catch (cause) {
      error.value = cause?.message || '保存 AI 配置失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function loadProfiles() {
    loading.value = true
    error.value = ''
    try {
      const result = await fetchProviderProfiles()
      profiles.value = Array.isArray(result?.items) ? result.items : []
      return profiles.value
    } catch (cause) {
      error.value = cause?.message || '加载 Provider 列表失败'
      profiles.value = []
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function createProfile(payload) {
    loading.value = true
    error.value = ''
    try {
      const created = await createProviderProfile(payload)
      await loadProfiles()
      return created
    } catch (cause) {
      error.value = cause?.message || '创建 Provider 失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function patchProfile(id, payload) {
    loading.value = true
    error.value = ''
    try {
      const updated = await updateProviderProfile(id, payload)
      await loadProfiles()
      return updated
    } catch (cause) {
      error.value = cause?.message || '更新 Provider 失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function removeProfile(id) {
    loading.value = true
    error.value = ''
    try {
      await deleteProviderProfile(id)
      await loadProfiles()
    } catch (cause) {
      error.value = cause?.message || '删除 Provider 失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function testProfile(id) {
    try {
      return await testProviderProfile(id)
    } catch (cause) {
      error.value = cause?.message || '测试 Provider 失败'
      throw cause
    }
  }

  return {
    config,
    profiles,
    loading,
    error,
    load,
    save,
    loadProfiles,
    createProfile,
    patchProfile,
    removeProfile,
    testProfile
  }
})
