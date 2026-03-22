import type { LinkFieldValue } from '../../../types'
import type { Core } from '@strapi/strapi'
import type { UID } from '@strapi/strapi'

/**
 * Builds a nested Strapi populate object from an array of dotted field paths.
 *
 * e.g. ['article_category.article_category_group.slug', 'article_category.slug']
 * →   { article_category: { populate: { article_category_group: true } } }
 */
function buildPopulate(paths: string[]): Record<string, unknown> {
  // Group remaining path tails by their first segment, ignoring leaf fields (no dot).
  const groups: Record<string, string[]> = {}
  for (const path of paths) {
    const dot = path.indexOf('.')
    if (dot === -1) continue // leaf field — no relation to populate
    const head = path.slice(0, dot)
    const tail = path.slice(dot + 1)
    ;(groups[head] ??= []).push(tail)
  }

  const result: Record<string, unknown> = {}
  for (const [relation, subPaths] of Object.entries(groups)) {
    const nested = buildPopulate(subPaths)
    result[relation] = Object.keys(nested).length > 0 ? { populate: nested } : true
  }
  return result
}

const service = ({ strapi }: { strapi: Core.Strapi }) => {
  return {
    getPluginConfig() {
      try {
        const config = strapi.config.get('plugin.link-field', { relations: {} })
        return config
      } catch (error) {
        console.error('Service: error getting plugin config:', error)
        return { relations: {} }
      }
    },

    async getRelationOptions(relationKey: string, search?: string) {
      try {
        if (!relationKey || !relationKey.startsWith('api::')) {
          console.error('Service: invalid relation key format:', relationKey)
          return []
        }

        const query: Parameters<typeof strapi.entityService.findMany>[1] = {}

        if (search) {
          query.filters = {
            $or: [
              { title: { $containsi: search } },
              { name: { $containsi: search } },
              { slug: { $containsi: search } },
            ],
          }
        }

        const contentType = strapi.contentTypes[relationKey]
        if (!contentType) {
          console.error('Service: content type not found:', relationKey)
          return []
        }

        const entities = await strapi.entityService.findMany(
          relationKey as UID.CollectionType,
          query,
        )

        return entities || []
      } catch (error) {
        console.error('Service: error fetching relation options:', error)
        return []
      }
    },

    async generateUrl(fieldData: LinkFieldValue) {
      try {
        if (!fieldData?.linkType || !fieldData?.relatedData) {
          return ''
        }

        const { linkType, relatedData } = fieldData

        if (relatedData && linkType.startsWith('api::')) {
          const config = this.getPluginConfig()
          const relationConfig = config.relations[linkType]

          if (relationConfig?.urlTemplate) {
            // Extract all dotted-path variable paths, e.g. 'article_category.article_category_group.slug'
            const dottedPaths = [...relationConfig.urlTemplate.matchAll(/\{([\w.]+)\}/g)]
              .map((m) => m[1])
              .filter((p) => p.includes('.'))

            let data: Record<string, unknown> = { ...relatedData }

            if (dottedPaths.length > 0 && relatedData.id != null) {
              const populate = buildPopulate(dottedPaths)
              const populated = await strapi
                .documents(linkType as UID.CollectionType)
                .findOne({ documentId: relatedData.documentId, populate })
              if (populated) {
                data = { ...data, ...populated }
              }
            }

            return this.processUrlTemplate(relationConfig.urlTemplate, data)
          }
        }

        return ''
      } catch (error) {
        console.error('Service: error generating URL:', error)
        return ''
      }
    },

    processUrlTemplate(template: string, data: Record<string, unknown>) {
      try {
        const result = template.replace(/\{([\w.]+)\}/g, (match, key: string) => {
          // Support both simple keys ({slug}) and dotted paths ({article_category.slug})
          const value = key.split('.').reduce<unknown>((obj, part) => {
            if (obj != null && typeof obj === 'object') {
              return (obj as Record<string, unknown>)[part]
            }
            return undefined
          }, data)
          return value != null ? String(value) : match
        })
        return result
      } catch (error) {
        console.error('Service: error processing URL template:', error)
        return template
      }
    },

    getConfiguredRelations() {
      try {
        const config = this.getPluginConfig()
        return Object.keys(config.relations || {})
      } catch (error) {
        console.error('Service: error getting configured relations:', error)
        return []
      }
    },
  }
}

export default service
