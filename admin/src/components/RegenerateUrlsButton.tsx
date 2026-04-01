import React, { useState, useEffect, useCallback } from 'react'
import { Button, Flex, Typography } from '@strapi/design-system'
import { useFetchClient, useQueryParams } from '@strapi/strapi/admin'
import { unstable_useContentManagerContext as useContentManagerContext } from '@strapi/strapi/admin'

interface RegenerateResult {
  updated: number
  skipped: number
  errors: number
}

const RegenerateUrlsButton: React.FC = () => {
  const { post, get } = useFetchClient()
  const [{ query }] = useQueryParams()
  const locale = ((query as any).plugins as any)?.i18n?.locale as string | undefined
  const { model } = useContentManagerContext()

  const [configuredRelations, setConfiguredRelations] = useState<string[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [result, setResult] = useState<RegenerateResult | null>(null)

  useEffect(() => {
    get('/link-field/relations')
      .then(({ data }) => setConfiguredRelations(data.relations || []))
      .catch(() => setConfiguredRelations([]))
  }, [get])

  const handleRegenerate = useCallback(async () => {
    if (!model) return
    setStatus('loading')
    setResult(null)
    try {
      const { data } = await post(`/link-field/relations/${model}/regenerate-urls`, {
        locale,
      })
      setResult(data)
      setStatus('done')
    } catch {
      setStatus('error')
    }
  }, [model, post, locale])

  // Only render when the current list view is a configured relation
  if (!model || !configuredRelations.includes(model)) {
    return null
  }

  return (
    <Flex gap={2} alignItems='center'>
      <Button
        variant='secondary'
        size='S'
        onClick={handleRegenerate}
        loading={status === 'loading'}
        disabled={status === 'loading'}
      >
        Regenerate URLs
      </Button>

      {status === 'done' && result && (
        <Typography variant='pi' textColor='success600'>
          {result.updated} updated
          {result.errors > 0 && `, ${result.errors} errors`}
        </Typography>
      )}

      {status === 'error' && (
        <Typography variant='pi' textColor='danger600'>
          Failed — check server logs
        </Typography>
      )}
    </Flex>
  )
}

export default RegenerateUrlsButton
