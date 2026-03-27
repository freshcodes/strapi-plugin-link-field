# Strapi Plugin Link Field

A custom field for Strapi that provides link functionality, supporting URLs, file uploads, and content relations.

![Link Field Screenshot](screenshot.png)

## Installation

```bash
npm install @fresh.codes/strapi-plugin-link-field
```

## Configuration

Configure content relations and URL templates:

```javascript
// config/plugins.js
module.exports = {
  'link-field': {
    enabled: true,
    config: {
      relations: {
        'api::page.page': {
          urlTemplate: '/pages/{slug}',
        },
        'api::product.product': {
          urlTemplate: '/products/{id}',
        },
        // there is also the support for nested subpaths within the same entity (as long as they exist)
        'api::article.article': {
          urlTemplate:
            '/articles/{article_category.article_category_group.slug}/{article_category.slug}/{slug}',
        },
      },
    },
  },
}
```

Template variables are replaced with actual values from the related content:

- `{id}` → Content ID
- `{slug}` → Content slug
- `{title}` → Content title
- Any other field name from the content (it can be also a reference to a relation with other entities, as long as you specify the final field eg. slug, documentId)

## Data Structure

The link field stores data in the following format:

```typescript
type LinkFieldData = {
  text?: string // Display text for the link
  linkType: 'url' | 'file' | UID.ContentType // Type of link (url, file, or relation key)
  relatedData?: {
    // Related content data or file
    id: number
    url?: string
    title?: string
    name?: string
    slug?: string
    [key: string]: unknown
  }
  openInNewTab?: boolean // Whether to open in new tab
  url?: string
}
```

## Batch Update

Anytime you want to change the plugin configuration, so that the url template changes, you can use the "Regenerate Urls" button on the list view of the defined entities in order to batch update all of the entities that are using the Link custom field in their schema (also in 1 level nested relations such as dynamic-zones).
This will update all of the "published" documents (in case of a draft/publish enabled content-type), since the drafts will always require a manual check.

## Localizations support

This plugin supports also the i18n native plugin offered by Strapi. The related entities will automatically pick the correct entities based on the locale provided by the admin panel.
You may also specify a custom translations map with the key of the ISO-code provided by Strapi if you want to have different routes based on the locale (eg.: in "en" locale you may want `/articles/slug-of-the-article` and in "it" you may want `/articoli/slug-of-the-article`).
To do so you can extend the configuration like this:

```javascript
 config: {
      translationsMap: {
        en: {
          articles: "articles",
        },
        it: {
          articles: "articoli",
        },
      },
      relations: {
        "api::article.article": {
          urlTemplate:
            "/[articles]/{article_category.article_category_group.slug}/{article_category.slug}/{slug}",
        },
      }
 }
```

## License

[MIT License](LICENSE)

Made by [Fresh Codes](https://fresh.codes).
