import type { GenericStrapiComponentWithLink, LinkFieldValue } from '../../../types'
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
        const config = strapi.config.get('plugin::link-field', {
          relations: {},
        })
        return config
      } catch (error) {
        console.error('Service: error getting plugin config:', error)
        return { relations: {} }
      }
    },

    async getRelationOptions(relationKey: string, search?: string, locale?: string) {
      try {
        if (!relationKey || !relationKey.startsWith('api::')) {
          console.error('Service: invalid relation key format:', relationKey)
          return []
        }
        //@ts-expect-error any
        const query: { filters: { [key: string]: unknown }; locale: string } = {}

        if (search) {
          query.filters = {
            $or: [
              { title: { $containsi: search } },
              { name: { $containsi: search } },
              { slug: { $containsi: search } },
            ],
          }
        }

        if (locale) {
          query.locale = locale
        }

        const contentType = strapi.contentTypes[relationKey]
        if (!contentType) {
          console.error('Service: content type not found:', relationKey)
          return []
        }

        const entities = await strapi.documents(relationKey as UID.CollectionType).findMany({
          ...query,
          status: 'published',
        })

        return entities || []
      } catch (error) {
        console.error('Service: error fetching relation options:', error)
        return []
      }
    },

    async generateUrl(fieldData: LinkFieldValue, locale: string): Promise<string | boolean> {
      try {
        if (!fieldData?.linkType || !fieldData?.relatedData) {
          return ''
        }

        const { linkType, relatedData } = fieldData

        if (relatedData && linkType.startsWith('api::')) {
          const config = this.getPluginConfig()
          const relationConfig = config.relations[linkType]

          if (relationConfig?.urlTemplate) {
            let finalUrlTemplate = ''
            const urlTemplateConfig = relationConfig.urlTemplate
            /**
             * we check if the urlTemplate is a string or an object
             */
            if (typeof urlTemplateConfig === 'object') {
              /**
               * In case of an object that means that we have
               * a multiple configuration based on locale
               * so we check the correct config for the current locale
               * otherwise fallback to first entry
               */
              if (urlTemplateConfig[locale]) {
                finalUrlTemplate = urlTemplateConfig[locale]
              } else {
                throw new Error(`Missing locale config in urlTemplate for: ${locale}`)
              }
            } else {
              /**
               * the urlTemplate config is a simple string, so nothing changes
               */
              finalUrlTemplate = urlTemplateConfig
            }

            // Extract all dotted-path variable paths, e.g. 'article_category.article_category_group.slug'
            const dottedPaths = [...finalUrlTemplate.matchAll(/\{([\w.]+)\}/g)]
              .map((m) => m[1])
              .filter((p) => p.includes('.'))

            let data: Record<string, unknown> = { ...relatedData }

            if (dottedPaths.length > 0 && relatedData.id != null) {
              const populate = buildPopulate(dottedPaths)
              const populated = await strapi.documents(linkType as UID.CollectionType).findOne({
                documentId: relatedData.documentId,
                populate,
                status: 'published',
                locale,
              })
              if (populated) {
                data = { ...data, ...populated }
              } else {
                // the entry is not found, probably has been deleted
                console.warn('An entry has not been found, documentId: ', relatedData.documentId)
                return false
              }
            }

            return this.processUrlTemplate(finalUrlTemplate, data)
          }
        }

        return ''
      } catch (error) {
        console.error('Service: error generating URL:', error)
        throw new Error('Service: error generating URL')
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

    async regenerateUrlsForRelation(relationKey: string, locale: string) {
      const config = this.getPluginConfig()
      const relationConfig = config.relations?.[relationKey]
      /**
       * this makes possilbe to access the various locales
       * in case it will be decided to use another type of batch operation
       * rn the decided approach is to manually go to the various locales list view and click on the regenerate url
       */
      // const locales = await strapi.plugin('i18n').service('locales').find()

      if (!relationConfig?.urlTemplate) {
        throw new Error(`No URL template configured for "${relationKey}"`)
      }

      let updated = 0
      let skipped = 0
      let errors = 0

      const contentType = strapi.contentTypes[relationKey]
      const hasDraftAndPublish = contentType.options?.draftAndPublish === true

      if (!contentType) {
        throw new Error(`Content type not found: "${relationKey}"`)
      }

      const linkFieldAttrs = Object.entries(contentType.attributes)
        .filter(
          ([, attr]: [string, any]) =>
            attr.customField === 'plugin::link-field.link-field' || attr.type === 'dynamiczone',
        )
        .map(([name]) => name)

      if (linkFieldAttrs.length > 0) {
        const uid = relationKey
        // Paginate through all documents of this content type
        const PAGE_SIZE = 100
        let offset = 0
        while (true) {
          let batch: Record<string, unknown>[]
          try {
            batch = (await strapi.documents(uid as UID.CollectionType).findMany({
              start: offset,
              limit: PAGE_SIZE,
              locale,
              populate: '*',
            })) as Record<string, unknown>[]
          } catch (err) {
            console.error(`Service: failed to fetch documents for ${uid}:`, err)
            break
          }

          if (!batch || batch.length === 0) break

          for (const entity of batch) {
            for (const attr of linkFieldAttrs) {
              const fieldData = entity[attr] as LinkFieldValue | null | unknown[]
              /**
               * check if is a direct field of LinkField or
               * a nested component or dynamic zone entry
               */
              if (Array.isArray(fieldData)) {
                /**
                 * we have to mantain the id of the untouched components,
                 * so that we do not eliminate them during the update
                 */
                //@ts-expect-error unknown
                if (fieldData.some((x) => (x.link as LinkFieldValue)?.linkType)) {
                  try {
                    // some of the fields have a nested link component
                    const updateObj: GenericStrapiComponentWithLink[] & number[] = []
                    for (const x of fieldData) {
                      const component = x as GenericStrapiComponentWithLink
                      if (component.link) {
                        // we have to regenerate the link only in case of a link relation with other entities
                        if (
                          component.link.linkType !== 'file' &&
                          component.link.linkType !== 'url'
                        ) {
                          const newUrl = await this.generateUrl(component.link, locale)
                          delete component.link.id
                          if (typeof newUrl === 'string') {
                            // the generateUrl has returned a new string
                            updateObj.push({
                              __component: component.__component,
                              // id: component.id,
                              link: {
                                ...component.link,
                                url: newUrl,
                              },
                            })
                          } else {
                            // the generateUrl has return either "" or false
                            updateObj.push(component)
                          }
                        } else {
                          // updateObj.push({
                          //   __component: component.__component,
                          //   id: component.id,
                          // })
                          updateObj.push(component)
                        }
                      } else {
                        // updateObj.push({
                        //   __component: component.__component,
                        //   id: component.id,
                        // })
                        updateObj.push(component)
                      }
                    }
                    /**
                     * if draft/publish is enabled, we first update the draft and then publish it
                     */
                    if (hasDraftAndPublish) {
                      await strapi.documents(uid as UID.CollectionType).update({
                        documentId: entity.documentId as string,
                        locale,
                        data: { [attr]: updateObj } as any,
                      })
                      const publishedEntry = await strapi
                        .documents(uid as UID.CollectionType)
                        .findOne({
                          documentId: entity.documentId as string,
                          locale,
                          status: 'published',
                          // data: { [attr]: updateObj } as any,
                        })
                      if (publishedEntry) {
                        await strapi.documents(uid as UID.CollectionType).publish({
                          documentId: publishedEntry.documentId as string,
                          locale,
                        })
                      }
                    } else {
                      await strapi.documents(uid as UID.CollectionType).update({
                        documentId: entity.documentId as string,
                        locale,
                        data: { [attr]: updateObj } as any,
                      })
                    }
                    updated++
                  } catch (error) {
                    console.error(
                      `Service: failed to regenerate URL for ${uid} documentId=${entity.documentId}:`,
                      error,
                    )
                    errors++
                  }
                }
              } else {
                if (
                  !fieldData ||
                  fieldData.linkType !== relationKey ||
                  !fieldData.relatedData?.documentId
                ) {
                  skipped++
                  continue
                }

                try {
                  const newUrl = await this.generateUrl(fieldData, locale)
                  if (!newUrl || newUrl === fieldData.url) {
                    skipped++
                    continue
                  }
                  await strapi.documents(uid as UID.CollectionType).update({
                    documentId: entity.documentId as string,
                    locale,
                    data: { [attr]: { ...fieldData, url: newUrl } } as any,
                  })
                  updated++
                } catch (err) {
                  console.error(
                    `Service: failed to regenerate URL for ${uid} documentId=${entity.documentId}:`,
                    err,
                  )
                  errors++
                }
              }
            }
          }

          if (batch.length < PAGE_SIZE) break
          offset += PAGE_SIZE
        }
      }

      return { updated, skipped, errors }
    },
  }
}

export default service
