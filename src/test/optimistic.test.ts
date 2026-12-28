import { describe, it, expect, vi } from 'vitest'
import { runOptimistic, makeTempId } from '@/lib/optimistic'

describe('runOptimistic', () => {
  it('applies the UI change before running the mutation', async () => {
    const order: string[] = []
    const result = await runOptimistic({
      apply: () => {
        order.push('apply')
        return () => order.push('rollback')
      },
      mutate: async () => {
        order.push('mutate')
        return 'ok'
      },
    })

    expect(result).toBe('ok')
    expect(order).toEqual(['apply', 'mutate'])
  })

  it('does not roll back on success', async () => {
    const rollback = vi.fn()
    await runOptimistic({
      apply: () => rollback,
      mutate: async () => 42,
    })
    expect(rollback).not.toHaveBeenCalled()
  })

  it('rolls back and rethrows when the mutation fails', async () => {
    const rollback = vi.fn()
    const boom = new Error('server rejected the change')

    await expect(
      runOptimistic({
        apply: () => rollback,
        mutate: async () => {
          throw boom
        },
      })
    ).rejects.toThrow('server rejected the change')

    expect(rollback).toHaveBeenCalledTimes(1)
  })

  it('never lets a rollback failure mask the original mutation error', async () => {
    const boom = new Error('original mutation failure')

    await expect(
      runOptimistic({
        apply: () => () => {
          throw new Error('rollback exploded')
        },
        mutate: async () => {
          throw boom
        },
      })
    ).rejects.toThrow('original mutation failure')
  })
})

describe('makeTempId', () => {
  it('produces unique, prefixed IDs', () => {
    const a = makeTempId('cat')
    const b = makeTempId('cat')
    expect(a).not.toBe(b)
    expect(a.startsWith('cat_')).toBe(true)
    expect(makeTempId().startsWith('tmp_')).toBe(true)
  })
})
