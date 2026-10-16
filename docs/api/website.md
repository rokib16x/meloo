# API: Website and shop

Shop categories, pages, blog.

Conventions (paths, filters, paging, errors, actions, webhooks) are in [../12-api-spec.md](../12-api-spec.md). Every resource below lists the **ERP model** and **ERPNext document type** it corresponds to, the **fields** to expose (our camelCase name, type, required, what it points to), the **actions** that change state, and whether **Meloo has the app and the API today**. Field lists come from the live demo and the ERPNext source and are the starting point for each resource's schema; trim and rename in the module's own service, never copy their wording.

## `/api/v1/public-categories`: Shop category

- ERP: `product.public.category` · ERPNext: `Website Item Group`
- Meloo today: app not built; API planned


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `name` | text | yes |  |
| `notInShop` | boolean |  |  |
| `parentId` | ref |  | `product.public.category` |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `seoName` | text |  |  |
| `childId` | list |  | `product.public.category` |
| `productTmplIds` | refs |  | `product.template` |

**ERPNext `Website Item Group`**: `item_group`* (link→Item Group)
(`*` = required.)


## `/api/v1/website-pages`: Website page

- ERP: `website.page` · ERPNext: `Web Page`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/website-pages/{id}/publish`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `url` | text | yes |  |
| `viewId` | ref | yes | `ir.ui.view` |
| `breadcrumbColor` | text |  |  |
| `breadcrumbOverlay` | boolean |  |  |
| `breadcrumbTextColor` | text |  |  |
| `breadcrumbVisible` | boolean |  |  |
| `footerVisible` | boolean |  |  |
| `headerColor` | text |  |  |
| `headerOverlay` | boolean |  |  |
| `headerTextColor` | text |  |  |
| `headerVisible` | boolean |  |  |
| `name` | text |  |  |
| `parentId` | ref |  | `website.page` |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `themeTemplateId` | ref |  | `theme.website.page` |
| `menuIds` | list |  | `website.menu` |


## `/api/v1/blog-posts`: Blog post

- ERP: `blog.post` · ERPNext: `Blog Post`
- Meloo today: app not built; API planned

- Actions: `POST /api/v1/blog-posts/{id}/publish`


| Field | Type | Req | Points to / choices |
|---|---|---|---|
| `blogId` | ref | yes | `blog.blog` |
| `name` | text | yes |  |
| `active` | boolean |  |  |
| `authorId` | ref |  | `res.partner` |
| `authorName` | text |  |  |
| `breadcrumbVisible` | boolean |  |  |
| `content` | html |  |  |
| `coverProperties` | text |  |  |
| `footerVisible` | boolean |  |  |
| `headerVisible` | boolean |  |  |
| `publishOn` | datetime |  |  |
| `publishedDate` | datetime |  |  |
| `recommendedNextPostId` | ref |  | `blog.post` |
| `seoName` | text |  |  |
| `subtitle` | text |  |  |
| `teaserManual` | text |  |  |
| `tagIds` | refs |  | `blog.tag` |
| `visits` (read-only) | integer |  |  |

