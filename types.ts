import { type UID } from '@strapi/strapi'

export type LinkFieldValue = {
  openInNewTab?: boolean | null
  linkType?: 'url' | 'file' | UID.ContentType | null
  relatedData?: LinkFieldRelatedData | null
  text?: string | null
  url?: string | null
  id?: number
}

export type LinkFieldRelatedData = {
  id?: number | null
  documentId?: string | null
  url?: string | null
  title?: string | null
  name?: string | null
  slug?: string | null
  [key: string]: unknown
}

export type GenericStrapiComponent = {
  __component: string
  id: number
}

export type GenericStrapiComponentWithLink = {
  __component: string
  id?: number
  link?: LinkFieldValue
}
