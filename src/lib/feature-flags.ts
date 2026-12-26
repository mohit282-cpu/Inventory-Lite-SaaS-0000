/**
 * Feature Flags & One-Click Kill Switches
 *
 * Allows disabling risky or broken features instantly via environment variables
 * (`FLAG_<UPPER_SNAKE_NAME>=false`) or runtime overrides without redeploying code.
 */

export type FeatureFlagName =
  | 'pos_barcode_scan'
  | 'mega_report_export'
  | 'cbms_sync'
  | 'background_jobs'
  | 'dark_mode'
  | 'two_factor_auth'

const DEFAULT_FLAGS: Record<FeatureFlagName, boolean> = {
  pos_barcode_scan: true,
  mega_report_export: true,
  cbms_sync: false,
  background_jobs: true,
  dark_mode: true,
  two_factor_auth: false,
}

const runtimeOverrides = new Map<string, boolean>()

function parseBoolEnv(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined
  const normalized = raw.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  return undefined
}

export function setFeatureFlagOverride(flag: FeatureFlagName | string, enabled: boolean): void {
  runtimeOverrides.set(flag, enabled)
}

export function clearFeatureFlagOverrides(): void {
  runtimeOverrides.clear()
}

export function isFeatureEnabled(flag: FeatureFlagName | string, fallback = false): boolean {
  if (runtimeOverrides.has(flag)) {
    return runtimeOverrides.get(flag) as boolean
  }

  if (typeof process !== 'undefined' && process.env) {
    const envKey = `FLAG_${flag.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
    const envVal = parseBoolEnv(process.env[envKey])
    if (envVal !== undefined) return envVal

    const publicEnvKey = `NEXT_PUBLIC_FLAG_${flag.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
    const publicVal = parseBoolEnv(process.env[publicEnvKey])
    if (publicVal !== undefined) return publicVal
  }

  return flag in DEFAULT_FLAGS ? DEFAULT_FLAGS[flag as FeatureFlagName] : fallback
}

export function getAllFeatureFlags(): Record<FeatureFlagName, boolean> {
  const result = {} as Record<FeatureFlagName, boolean>
  for (const key of Object.keys(DEFAULT_FLAGS) as FeatureFlagName[]) {
    result[key] = isFeatureEnabled(key, DEFAULT_FLAGS[key])
  }
  return result
}
