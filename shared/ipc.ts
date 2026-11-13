import type { Dataset, Result, SettingsInput, SettingsView, TestInfo } from './types'

// Kontrak API yang diekspos preload sebagai window.api.
export interface Api {
  settings: {
    get(): Promise<Result<SettingsView>>
    save(input: SettingsInput): Promise<Result<SettingsView>>
    test(input: SettingsInput): Promise<Result<TestInfo>>
  }
  sync: {
    run(): Promise<Result<Dataset>>
  }
  dataset: {
    get(): Promise<Result<Dataset | null>>
  }
  shell: {
    openExternal(url: string): Promise<Result<true>>
  }
}
